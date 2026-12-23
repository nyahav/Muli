import assert from "node:assert/strict";
import { test } from "node:test";
import { formatList, parseMessage } from "../src/index.ts";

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
test("remove", () => {
  for (const t of ["תוריד את החלב", "בלי חלב", "מחק חלב"]) {
    const p = parseMessage(t);
    assert.ok(p.intent === "remove" && p.items[0]!.key === "חלב", t);
  }
});
test("list is grouped by department", () => {
  assert.equal(formatList(add('חלב 2, 2 ק"ג עגבניות')), '*ירקות ופירות*\n• עגבניות, 2 ק"ג\n\n*חלב וביצים*\n• חלב × 2');
});
