import assert from "node:assert/strict";
import { test } from "node:test";
import { type Basket, type Op, applyOp, formatList, DEPARTMENTS, parseMessage, plainCommand, parseNew, browseShelf, withoutGreeting, readOps } from "../src/index.ts";

const add = (text: string) => {
  const p = parseMessage(text);
  assert.equal(p.intent, "add", text);
  return (p as Extract<typeof p, { intent: "add" }>).items;
};
const short = (text: string) => add(text).map((i) => `${i.name}/${i.quantity}/${i.unit}`);

const cases: [string, string[]][] = [
  ["חלב, ביצים ועגבניות", ["חלב/1/unit", "ביצים/1/unit", "עגבניות/1/unit"]],
  ["חלב ביצים לחם", ["חלב/1/unit", "ביצים/1/unit", "לחם/1/unit"]],
  ["חלב 2\n6 מלפפונים\nקוטג'", ["חלב/2/unit", "מלפפונים/6/unit", "קוטג/1/unit"]],
  ['2 ק"ג עגבניות', ["עגבניות/2/kg"]],
  ["חצי קילו בשר טחון", ["בשר טחון/0.5/kg"]],
  ["קילו וחצי תפוחי אדמה", ["תפוחי אדמה/1.5/kg"]],
  ["עגבניה", ["עגבניות/1/unit"]],
  ["1.5 ליטר קולה", ["קולה/1.5/l"]],
  ["קולה 1,5 ליטר, חלב", ["קולה/1.5/l", "חלב/1/unit"]],
  ["שתי חבילות פסטה", ["פסטה/2/pack"]],
  ["חלב 3%", ["חלב 3%/1/unit"]],
  ["עגבניות ו-2 קילו מלפפונים", ["עגבניות/1/unit", "מלפפונים/2/kg"]],
  ["רסק עגבניות", ["רסק עגבניות/1/unit"]],
  ["וופלים", ["וופלים/1/unit"]],
  ["לחם ווופלים", ["לחם/1/unit", "וופלים/1/unit"]],
  ["צריך חלב ולחם", ["חלב/1/unit", "לחם/1/unit"]],
  ["שקיות זבל", ["שקיות זבל/1/unit"]],
  ["- חלב\n- לחם x2", ["חלב/1/unit", "לחם/2/unit"]],
  ["נרות יום הולדת", ["נרות יום הולדת/1/unit"]],
];
for (const [text, want] of cases) test(text.replace(/\n/g, " / "), () => assert.deepEqual(short(text), want));

test("department follows the first noun, unknown goes to other", () => {
  assert.equal(add("חלב 3% תנובה")[0]!.department, "חלב וביצים");
  assert.equal(add("שוקולד חלב")[0]!.department, "חטיפים ומתוקים");
  assert.equal(add("נרות")[0]!.department, "שונות");
});
test("optional items", () => {
  const [a, b] = add("חלב, ואם יש אז תותים");
  assert.equal(a!.optional, false);
  assert.deepEqual([b!.name, b!.optional], ["תותים", true]);
});
test("commands", () => {
  assert.deepEqual(parseMessage("כמה עולה חלב?"), { intent: "price", query: "חלב" });
  assert.deepEqual(parseMessage("מחיר של קוטג'"), { intent: "price", query: "קוטג" });
  for (const [t, i] of [["תפריט", "help"], ["הרשימה שלי", "show"], ["היי!", "hello"], ["תודה", "thanks"], ["סל חדש", "new"], ["מחק אותי", "delete_me"]])
    assert.equal(parseMessage(t!).intent, i, t);
});
test("asking what the store has is not adding to the list", () => {
  assert.deepEqual(parseMessage("איזה דגים יש"), { intent: "price", query: "דגים" });
  assert.deepEqual(parseMessage("יש בסופר אמנון?"), { intent: "price", query: "אמנון" });
});
test("page changes can be repeated safely, and never touch another basket", () => {
  let b: Basket = { id: "1", items: [] };
  const ops: Op[] = [
    { basketId: "1", type: "add", text: "חלב 2, לחם" }, { basketId: "1", type: "check", key: "חלב", checked: true },
    { basketId: "1", type: "quantity", key: "לחם", quantity: 3 }, { basketId: "2", type: "remove", key: "לחם" },
  ];
  for (const op of ops) b = applyOp(applyOp(b, op), op);
  assert.deepEqual(b.items.map((i) => [i.key, i.quantity, i.checked]), [["חלב", 2, true], ["לחם", 3, false]]);
  assert.deepEqual(applyOp(b, { basketId: "1", type: "add", text: "חלב" }).items[0]!.checked, false);
  assert.deepEqual(applyOp(b, { basketId: "1", type: "finish", carry: true }).items.map((i) => i.key), ["לחם"]);
  assert.equal(readOps([{ basketId: "1", type: "quantity", key: "x", quantity: -1 }]), undefined);
  assert.equal(readOps([{ basketId: "1; drop", type: "remove", key: "x" }]), undefined);
  assert.ok(readOps(ops));
});
test("greets by the new name and the old one", () => {
  for (const t of ["מלי", "היי מלי", "תגידו למלי", "היי מולי"]) assert.equal(parseMessage(t).intent, "hello", t);
});
test("a greeting alone says hello, and otherwise only the rest counts", () => {
  for (const t of ["היי", "הייייי", "שלום", "מה נשמע מלי", "מה נשמע מלי?", "היי, מה קורה? 👋🏽", "שלום מלי!", "בוקר טוב מלי", "Hi"]) assert.equal(parseMessage(t).intent, "hello", t);
  const p = parseMessage("היי מלי, חלב 2 וביצים");
  assert.deepEqual(p.intent === "add" && p.items.map((i) => i.name), ["חלב", "ביצים"]);
  assert.deepEqual(parseMessage("היי, מבצעים"), { intent: "deals" });
  assert.equal(withoutGreeting("היסטמין"), "היסטמין");
  assert.equal(withoutGreeting("חלב, שלום"), "חלב, שלום");
});
test("every department has its own emoji in the list", () => {
  const heads = DEPARTMENTS.map((department) => formatList([{ name: "x", department, quantity: 1, unit: "unit", optional: false }]).split(" ")[0]);
  assert.equal(new Set(heads).size, DEPARTMENTS.length);
});
test("questions stay off the list", () => {
  assert.deepEqual(parseMessage("כלום,מה המבצעים?"), { intent: "deals" });
  assert.deepEqual(parseMessage("מה המבצעים?"), { intent: "deals" });
  for (const t of ["כלום", "מה אתה יודע לעשות?", "איך מוסיפים פריט"]) assert.deepEqual(parseMessage(t), { intent: "add", items: [] }, t);
  assert.deepEqual(parseNew("חלב, מה המבצעים?, מי סודה").map((i) => i.name), ["חלב", "מי סודה"]);
  const p = parseMessage("תוריד כלום"); // the ones already on a list can still come off
  assert.equal(p.intent === "remove" && p.items[0]!.name, "כלום");
});
test("a product from the search joins once, and stays at the supermarket", () => {
  const product = { id: "7", name: "חלב קוקוס 400 מל", price: 8, weighted: false };
  const op: Op = { basketId: "1", type: "product", product };
  let b: Basket = { id: "1", items: [], suppliers: [{ name: "מכולת", departments: DEPARTMENTS }] };
  b = applyOp(applyOp(b, op), op);
  assert.deepEqual(b.items.map((i) => [i.name, i.quantity, i.product?.id, i.supplier]), [[product.name, 1, "7", undefined]]);
  assert.ok(readOps([op]));
  assert.equal(readOps([{ ...op, product: { id: "x", name: "a" } }]), undefined);
});
test("search shows everything that carries the word", () => {
  const p = (id: string, name: string, sold = 1) => ({ id, name, search: name, price: Number(id), weighted: false, sold, size: { amount: 1000, of: "ml" as const } });
  const { products, count } = browseShelf([p("5", "חלב טרי"), p("6", "חלב קוקוס"), p("7", "שוקו חלב"), p("8", "חלבה"), p("9", "לחם")], "חלב", 3);
  assert.equal(count, 4);
  assert.ok(products.some((x) => x.name === "חלב קוקוס") && !products.some((x) => x.name === "חלבה"));
});
test("final letters in commands", () => {
  for (const t of ["תוסיף חלב", "תוסיפי חלב", "תוסיפו חלב", "תקני חלב"]) { const p = parseMessage(t); assert.equal(p.intent === "add" && p.items[0]!.name, "חלב", t); }
});
test("deals", () => {
  for (const t of ["מבצעים", "מבצעי היום", "מה במבצע?", "איזה מבצעים יש היום", "הנחות", "ההנחות", "הנחות היום", "מה בהנחה היום?"]) assert.deepEqual(parseMessage(t), { intent: "deals" }, t);
  for (const t of ["מבצעים על קפה", "מבצע על קפה"]) assert.deepEqual(parseMessage(t), { intent: "deals", query: "קפה" }, t);
});
test("remove", () => {
  for (const t of ["תוריד את החלב", "בלי חלב", "מחק חלב"]) {
    const p = parseMessage(t);
    assert.ok(p.intent === "remove" && p.items[0]!.key === "חלב", t);
  }
});
test("list is grouped by department", () => {
  assert.equal(formatList(add('חלב 2, 2 ק"ג עגבניות')), '🥕 *ירקות ופירות*\nעגבניות, 2 ק"ג\n\n🥛 *חלב וביצים*\nחלב × 2');
});

test("the settings, by any of their names", () => {
  for (const t of ["הגדרות", "להחליף סופר", "לשנות סניף", "באיזה סניף אני", "מצב כהה"]) assert.equal(parseMessage(t).intent, "settings", t);
  for (const t of ["סוכריות", "חלב, הגדרות טובות"]) assert.equal(parseMessage(t).intent, "add", t);
});
test("connecting an agent is a command, and never an item", () => {
  for (const t of ["לחבר סוכן", "תחבר את Muse", "לחבר ל-Claude", "סוכן אישי", "חיבור לסוכן אישי"]) assert.equal(parseMessage(t).intent, "agent", t);
  for (const t of ["לנתק סוכן", "לנתק את הסוכן"]) assert.equal(parseMessage(t).intent, "settings", t);
});

test("Muli is a she, and people write to her that way", () => {
  for (const [her, plain] of [["תורידי את הביצים", "תוריד את הביצים"], ["תמחקי חלב", "תמחק חלב"], ["תסירי את החלב", "תוריד את החלב"], ["היי מלי, תורידי חלב", "תוריד חלב"], ["תראי לי את הרשימה", "הרשימה"], ["תראי לי מבצעים", "מבצעים"], ["מחקי אותי", "מחק אותי"], ["תמחקי אותי", "מחק אותי"], ["תוסיפי חלב 2", "תוסיף חלב 2"], ["תחברי סוכן", "לחבר סוכן"]]) {
    const [a, b] = [her!, plain!].map((t) => { const p = parseMessage(t); return [p.intent, "items" in p && p.items.map((i) => [i.key, i.quantity])]; });
    assert.deepEqual(a, b, her);
  }
  assert.equal(plainCommand("הבית: תורידי חלב"), "הבית: תוריד חלב");
});

test("a sentence with no product in it is not a grocery", () => {
  for (const t of ["אני אחזור אליך מחר בבוקר עם תשובה", "אתמול היה ממש נחמד אצל ההורים שלי", "הגיעה אליך הודעה חדשה מהבנק שלך", "נוכל לדבר אחר כך?"]) assert.equal(parseMessage(t).intent, "unclear", t);
  for (const t of ["ליים", "ליים, קייל, פיטאיה, רוקט, ארטישוק", "מתנה ליום הולדת", "תוסיף כדור ים גדול לילדים של השכנים", "חלב\nאני אחזור אליך מחר בבוקר עם תשובה", "קפסולות קפה חזק במיוחד של נספרסו", "נייר עטיפה צבעוני גדול למתנות של הילדים"]) assert.equal(parseMessage(t).intent, "add", t);
});
