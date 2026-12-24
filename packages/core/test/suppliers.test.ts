import assert from "node:assert/strict";
import { test } from "node:test";
import { type Basket, SUPPLIER_IDEAS, aisleOf, applyOp, formatList, isSupplier, readOps, readSupplier, tidyDealName, withSupplier } from "../src/index.ts";

const [grocer, butcher] = SUPPLIER_IDEAS as [typeof SUPPLIER_IDEAS[0], typeof SUPPLIER_IDEAS[0]];

test("saying where things are bought", () => {
  assert.deepEqual(readSupplier("אני קונה ירקות בירקן", []), { type: "buy", supplier: grocer });
  assert.deepEqual(readSupplier("קונים ירקות ופירות אצל הירקן", []), { type: "buy", supplier: grocer });
  assert.deepEqual(readSupplier("אנחנו קונים בשר ודגים בקצב", []), { type: "buy", supplier: butcher });
  assert.deepEqual(readSupplier("קונים ירקות בשוק הכרמל", []), { type: "buy", supplier: { name: "שוק הכרמל", departments: ["ירקות ופירות"] } });
  assert.deepEqual(readSupplier("קונים ירקות בסופר", [grocer]), { type: "back", departments: ["ירקות ופירות"] });
  assert.deepEqual(readSupplier("הכול בסופר", [grocer]), { type: "back" });
  for (const t of ["רשימה לירקן", "מה צריך מהירקן", "ירקן"]) assert.deepEqual(readSupplier(t, [grocer]), { type: "list", name: "ירקן" }, t);
});
test("groceries are not suppliers", () => {
  for (const t of ["חלב, ביצים", "ירקן", "לחם", "ירקות", "רשימה", "לקנות בשר", "2 קילו בננות"]) assert.equal(readSupplier(t, []), undefined, t);
  assert.equal(readSupplier("הרשימה", [grocer]), undefined);
});
test("a department is bought in one place", () => {
  const both = withSupplier([grocer], { name: "שוק", departments: ["ירקות ופירות"] }, true);
  assert.deepEqual(both.map((s) => s.name), ["שוק"]);
  assert.deepEqual(withSupplier(both, both[0]!, false), []);
});

test("the page moves items at once, and back", () => {
  let b: Basket = { id: "1", items: [] };
  const go = (op: Parameters<typeof applyOp>[1] extends infer O ? O extends { basketId: string } ? Omit<O, "basketId"> : never : never) => { b = applyOp(b, { ...op, basketId: "1" } as Parameters<typeof applyOp>[1]); };
  const at = () => Object.fromEntries(b.items.map((i) => [i.key, i.supplier]));
  go({ type: "add", text: "עגבניות, חלב" } as never);
  go({ type: "supplier", supplier: grocer, on: true } as never);
  go({ type: "add", text: "מלפפונים" } as never);
  assert.deepEqual(at(), { עגבניות: "ירקן", חלב: undefined, מלפפונים: "ירקן" });
  go({ type: "place", key: "עגבניות", supplier: null } as never);
  assert.equal(at()["עגבניות"], undefined);
  assert.equal(formatList(b.items), "🥕 *ירקות ופירות*\n• עגבניות\n\n🥛 *חלב וביצים*\n• חלב\n\n🥕 *ירקן*\n• מלפפונים");
  go({ type: "supplier", supplier: grocer, on: false } as never);
  assert.ok(b.items.every((i) => !i.supplier));
});
test("network data is checked", () => {
  assert.ok(isSupplier(grocer));
  for (const s of [null, { name: "x".repeat(21), departments: [] }, { name: "סופר", departments: [] }, { name: "ירקן", departments: ["אין כזו"] }]) assert.ok(!isSupplier(s));
  assert.ok(readOps([{ basketId: "1", type: "place", key: "חלב", supplier: null }]));
  assert.equal(readOps([{ basketId: "1", type: "supplier", supplier: { name: 5 }, on: true }]), undefined);
});

test("store names find their department", () => {
  const cases: Record<string, string> = {
    "פיין קט כריות סלמון": "חיות", "מרכך כביסה מרוכז": "ניקיון ובית", "כנפית עוף טרי": "בשר, עוף ודגים", "מלאווח 700 גרם": "קפואים",
    "קוקה קולה": "שתייה", "גבינת ברי יורו": "חלב וביצים", "רוטב עגבניות פרי ניר": "מזווה", "מקרר משרדי שחור": "שונות", "קמח פיצה מנופה": "מזווה", "אטריות ביצים עבות": "מזווה", "גבינת שמנת זיתים": "חלב וביצים", "דניס טרי": "בשר, עוף ודגים", "פתיתים מקמח מלא": "מזווה", "סבון נוזלי 1 ליטר": "טיפוח ותינוקות",
  };
  for (const [name, department] of Object.entries(cases)) assert.equal(aisleOf(name), department, name);
  assert.equal(aisleOf("תומר", "גבינה צהובה 200 גרם"), "חלב וביצים");
});
test("the chain's notes stay out of deal names", () => {
  const many = [1, 2].map((n) => ({ id: String(n), name: "x", price: 1, weighted: false }));
  assert.equal(tidyDealName('כנפית טרי 2קג ב35- רשתי', many), "כנפית טרי");
  assert.equal(tidyDealName("צוואר כבש מעובד מופשר 59.90 רשתי", many), "צוואר כבש מעובד מופשר");
  assert.equal(tidyDealName('פינוק סבון נוזלי 700 מ"ל עד 3 יח', many), 'פינוק סבון נוזלי 700 מ"ל');
});
