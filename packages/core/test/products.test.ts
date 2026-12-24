import assert from "node:assert/strict";
import { test } from "node:test";
import { type Listed, type Need, type Product, basketTotal, cost, matchProduct, normalize, options, parseMessage, promoText } from "../src/index.ts";

let next = 1;
const item = (name: string, price: number, more: Partial<Listed> = {}): Listed =>
  ({ id: String(next++), name, price, weighted: false, search: normalize(name), sold: 1e12, ...more });
const g = (amount: number) => ({ size: { amount, of: "g" as const } });
const ml = (amount: number) => ({ size: { amount, of: "ml" as const } });
const kg = { weighted: true };
const shelf = [
  item("חלב תנובה טרי קרט+ פ", 6.92, ml(1000)), item("חלב בקרטון 3% 2 ליטר", 14.7, ml(2000)), item("חלב קוקוס 500 מ\"ל", 13.9, ml(500)),
  item("חלבה ממולאת", 59, kg), item("לימון", 6.9, kg), item("שוופס מוגז לימונדה", 12.9, ml(1500)), item("גרעין מלון", 69, kg),
  item("מלפפון", 9.9, kg), item("מלפפון במלח 12-10 56", 9.9, g(560)), item("תפו\"א לבן ארוז", 4.9, kg),
  item("חיתול לילה האגיס", 41.5), item("חיתולים ליטל בייביז", 28.9), item("גרנולה א", 13.9, g(300)),
  item("חומוס אחלה 750 גרם", 11.9, g(750)), item("קמח לבן ישן", 1, { ...g(1000), sold: 1e12 - 9 * 86_400_000 }), item("קמח לבן 1 קג", 3.9, g(1000)),
];
const pick = (name: string, chosen?: string) => { const m = matchProduct(shelf, name, chosen); return m.product?.name ?? m.match; };

test("generic words find the real thing", () => {
  assert.equal(pick("חלב"), "חלב תנובה טרי קרט+ פ");
  assert.equal(pick("לימונים"), "לימון");
  assert.equal(pick("מלפפונים"), "מלפפון");
  assert.equal(pick("מלפפונים חמוצים"), "מלפפון במלח 12-10 56");
  assert.equal(pick("תפוחי אדמה"), 'תפו"א לבן ארוז');
  assert.equal(pick("קמח"), "קמח לבן 1 קג"); // the cheaper one hasn't sold for over a week
});
test("asks when the household must choose, and remembers", () => {
  assert.equal(pick("חיתולים"), "ask");
  assert.equal(pick("חיתולים", shelf[11]!.id), "חיתולים ליטל בייביז");
  assert.equal(pick("חיתולים", "999999"), "ask"); // no longer sold
});
test("doesn't invent products", () => {
  assert.equal(pick("מלון"), "none"); // melon seeds are not a melon
  assert.equal(pick("חד קרן"), "none");
  assert.equal(pick("חומוס אחלה"), "חומוס אחלה 750 גרם");
  assert.ok(!options(shelf, "חלב", 9).some((p) => p.name.startsWith("חלבה")));
});
test("cost by package, weight and count", () => {
  const p = (price: number, more: Partial<Product> = {}): Product => ({ id: "1", name: "x", price, weighted: false, ...more });
  const need = (name: string, quantity = 1, unit: Need["unit"] = "unit"): Need => ({ name, quantity, unit });
  const total = (n: Need, of: Product) => cost(n, of).total;
  assert.equal(total(need("חלב", 2), p(7)), 14);
  assert.equal(total(need("חלב", 2, "l"), p(7, ml(1000))), 14);
  assert.equal(total(need("חלב", 1, "l"), p(14, ml(2000))), 14);
  assert.equal(total(need("אורז", 1, "kg"), p(5, g(500))), 10);
  assert.equal(total(need("ביצים", 24), p(14)), 28);
  assert.equal(total(need("ביצים", 2), p(14)), 28);
  assert.deepEqual(cost(need("עגבניות", 2, "kg"), p(8.9, kg)), { total: 17.8, about: false });
  assert.deepEqual(cost(need("עגבניות"), p(8.9, kg)), { total: 8.9, about: true });
  assert.deepEqual(cost(need("מלפפונים", 6), p(9.9, kg)), { total: 5.94, about: true });
  assert.deepEqual(cost(need("אבטיח"), p(5.9, kg)), { total: 29.5, about: true });
});
test("deals count only when there are enough", () => {
  const deal: Product = { id: "1", name: "x", price: 8, weighted: false, promo: { qty: 3, total: 20 } };
  const total = (quantity: number) => cost({ name: "במבה", quantity, unit: "unit" }, deal).total;
  assert.deepEqual([total(2), total(3), total(4)], [16, 20, 28]);
  assert.equal(cost({ name: "במבה", quantity: 2, unit: "unit" }, { ...deal, promo: { qty: 1, total: 5 } }).total, 10);
});
test("basket total says what it leaves out", () => {
  const line = (name: string, optional = false) => ({ name, quantity: 1, unit: "unit" as const, optional, ...matchProduct(shelf, name) });
  const t = basketTotal([line("חלב"), line("קמח"), line("חיתולים"), line("מלון"), line("חומוס אחלה", true)]);
  assert.deepEqual(t, { total: 10.82, about: false, priced: 2, counted: 4, ask: ["חיתולים"], missing: ["מלון"], elsewhere: [] });
  const other = basketTotal([line("חלב"), { ...line("קמח"), supplier: "ירקן" }]);
  assert.deepEqual([other.counted, other.priced, other.elsewhere], [1, 1, ["ירקן"]]);
});
test("deals by weight, and deals with a limit", () => {
  const beef: Product = { id: "1", name: "x", price: 74.9, weighted: true, promo: { qty: 1.9, total: 128.25 } };
  const kilos = (quantity: number) => cost({ name: "בשר טחון", quantity, unit: "kg" }, beef).total;
  assert.deepEqual([kilos(1), kilos(2)], [74.9, 135]);
  const soap: Product = { id: "1", name: "x", price: 10, weighted: false, promo: { qty: 1, total: 5, limit: 2 } };
  assert.equal(cost({ name: "אקונומיקה", quantity: 3, unit: "unit" }, soap).total, 20);
  assert.deepEqual([promoText(beef), promoText(soap), promoText({ ...beef, promo: { qty: 0.25, total: 20 } })], ['2 ק"ג ב-135 ₪', "עד 2 פעמים בקנייה", "250 גרם ב-20 ₪"]);
});
test("asking for the total", () => {
  for (const t of ["כמה יוצא", "כמה זה יוצא?", "כמה עולה הסל", "כמה יעלה לי הכול", "כמה הסל שלי"]) assert.equal(parseMessage(t).intent, "total", t);
  assert.equal(parseMessage("כמה עולה חלב").intent, "price");
});

test("other chains call things by other names", () => {
  const other = [
    item("ביצים 18 יח' גדול מן", 21.7), item("בננות", 7.9, kg), item("גבינה צהובה עמק 28%", 18.9, g(200)), item("גבינה צהובה עמק לייט", 12.9, g(200)),
    item("שמן זית למאור הנרות", 14.9, ml(1000)), item("שמן זית כתית", 34.9, ml(1000)), item("עוף שלם קפוא", 15.9, kg), item("סודה לשתיה מיה 600", 14.9, g(600)),
    item("מארז 11 פיתות רמי לו", 10), item("פיתות כוסמין 10 יח", 9),
  ];
  const at = (name: string) => { const m = matchProduct(other, name); return m.product?.name ?? m.match; };
  assert.equal(at("ביצים"), "ביצים 18 יח' גדול מן");
  assert.equal(at("בננות"), "בננות");
  assert.equal(at("גבינה צהובה"), "גבינה צהובה עמק 28%");
  assert.equal(at("שמן זית"), "שמן זית כתית"); // the other one is for candles
  assert.equal(at("עוף"), "none"); // better no price than a frozen one
  assert.equal(at("סודה"), "none"); // baking soda is not a drink
  assert.equal(at("פיתות"), "מארז 11 פיתות רמי לו");
  // 30 eggs are two packs of 18 here, and three of 12 at Yochananof.
  assert.equal(cost({ name: "ביצים", quantity: 30, unit: "unit" }, other[0]!).packs, 2);
});
