import assert from "node:assert/strict";
import { test } from "node:test";
import { type Bought, type Trip, groceryOf, howOften, parseMessage, regularsOf, spending, tooSoon } from "../src/index.ts";

const buy = (name: string, quantity = 1, code?: string): Bought => ({ ...groceryOf(name)!, quantity, unit: Number.isInteger(quantity) ? "unit" : "kg", measured: true, ...(code && { code }) });
const trip = (date: string, ...items: Bought[]): Trip => ({ date, items });

test("the shop's names become everyday words", () => {
  for (const [store, name] of [
    ["קוטג תנובה גביע 250", "קוטג"], ["ספגטי ליגורי מספר 3", "פסטה"], ['תפו"א אדום בתפזורת', "תפוחי אדמה"], ["חצי אבטיח", "אבטיח"], ["עגבניה", "עגבניות"],
    ["*מבצע* שמן זית ישראל", "שמן זית"], ["מלפפון במלח 560 גרם", "מלפפונים חמוצים"], ["עגבניות מקולפות 400", "עגבניות מרוסקות"], ["מרכך כיף שמן קוקוס ו", "מרכך שיער"], ["ביצים 12 יח  גדול", "ביצים"],
  ]) assert.equal(groceryOf(store!)?.name, name, store);
  assert.deepEqual([groceryOf("טופו קשה משפחתי 500")!.name, groceryOf("לאבנה כפרית 5%")!.own, groceryOf("קמח שקדים 500 גרם")!.name], ["טופו קשה משפחתי", true, "קמח שקדים"]);
  assert.equal(groceryOf("חלב עיזים 1 ליטר")!.own, true); // not the usual milk
  assert.equal(groceryOf("שקית גופיה יוחננוף"), undefined);
  for (const fee of ["פיקדון בקבוק", "משלוח אינטרנט", 'קופון 25 ש"ח']) assert.equal(groceryOf(fee), undefined, fee);
});

test("two trips are not enough to know", () => {
  assert.deepEqual(regularsOf([trip("2026-12-01", buy("פסטה פנה")), trip("2026-12-10", buy("פסטה פנה"))], "2026-12-20"), { trips: 2, regulars: [] });
});

test("what comes back, how much, how often and what is running out", () => {
  const { trips, regulars } = regularsOf([
    trip("2026-11-01", buy("קוטג תנובה", 2, "7290000041445"), buy("עגבניה", 0.9), buy("טחינה")),
    trip("2026-11-08", buy("קוטג תנובה", 2, "7290000041445"), buy("ליים ארוז")),
    trip("2026-11-15", buy("קוטג תנובה", 1, "7290000041445"), buy("קוטג תנובה", 1, "7290000041445"), buy("עגבניה", 1.2)),
    trip("2026-11-22", buy("קוטג תנובה", 2, "7290000041445"), buy("עגבניה", 1.1), buy("טחינה")),
  ], "2026-11-29");
  assert.equal(trips, 4);
  const [cottage, tomatoes, tahini] = regulars;
  assert.deepEqual([cottage!.name, cottage!.times, cottage!.every, cottage!.due, cottage!.quantity, cottage!.code], ["קוטג", 4, 7, true, 2, "7290000041445"]);
  assert.deepEqual([tomatoes!.name, tomatoes!.quantity, tomatoes!.unit, tomatoes!.due], ["עגבניות", 1, "kg", false]);
  assert.equal(tooSoon(tomatoes!), true);
  assert.deepEqual([tahini!.name, tahini!.every, tahini!.due, tooSoon(tahini!)], ["טחינה", undefined, false, false]); // twice is a habit, but not a rhythm
  assert.equal(regulars.length, 3); // lime was once
});

test("a receipt and the ticked list of the same shopping count once", () => {
  const ticked = (date: string): Trip => trip(date, { ...buy("חלב"), measured: false });
  const { trips, regulars } = regularsOf([trip("2026-11-01", buy("חלב תנובה טרי", 2)), ticked("2026-11-01"), ticked("2026-11-09"), trip("2026-11-10", buy("חלב תנובה טרי", 2)), ticked("2026-11-20")], "2026-11-30");
  assert.deepEqual([trips, regulars[0]!.times, regulars[0]!.quantity], [3, 3, 2]);
});

test("what they stopped buying is forgotten", () => {
  const old = ["2026-05-01", "2026-05-08", "2026-05-15"].map((d) => trip(d, buy("אבטיח")));
  assert.equal(regularsOf([...old, trip("2026-12-01", buy("תה"))], "2026-12-10").regulars.length, 0);
});

test("a product that keeps changing is not remembered as one", () => {
  const { regulars } = regularsOf(["1", "2", "3"].map((n) => trip(`2026-11-0${Number(n) * 3}`, buy("פסטה פנה", 1, `800469005204${n}`))), "2026-11-20");
  assert.deepEqual([regulars[0]!.name, regulars[0]!.code], ["פסטה", undefined]);
});

test("spending by month, without the month that isn't over", () => {
  const r = [["2026-12-03", 60], ["2026-11-20", 300.1], ["2026-11-02", 99.9], ["2026-10-05", 200]].map(([date, total]) => ({ date: String(date), total: Number(total) }));
  assert.deepEqual(spending(r, "2026-12-26"), { months: [{ month: "2026-12", total: 60, count: 1 }, { month: "2026-11", total: 400, count: 2 }, { month: "2026-10", total: 200, count: 1 }], average: 300 });
  assert.equal(spending(r.slice(0, 2), "2026-12-26").average, undefined);
});

test("words", () => {
  assert.deepEqual([3, 7, 13, 21, 30, 61].map(howOften), ["בערך כל 3 ימים", "בערך כל שבוע", "בערך כל שבועיים", "בערך כל 3 שבועות", "בערך כל חודש", "בערך כל חודשיים"]);
  for (const t of ["הקבועים שלי", "קבועים", "מה אני קונה בדרך כלל", "תציע קבועים", "הרגילים", "מה הקבועים שלנו"]) assert.equal(parseMessage(t).intent, "usual", t);
  for (const t of ["קבלות", "הקבלות שלי", "היסטוריה", "היסטוריית קניות", "כמה הוצאתי החודש"]) assert.equal(parseMessage(t).intent, "receipts", t);
  assert.equal(parseMessage("חלב רגיל").intent, "add");
});
