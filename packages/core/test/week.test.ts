import assert from "node:assert/strict";
import { test } from "node:test";
import { IDEAS, MEALS, type Recipe, daysToFill, dishKey, findDish, isMeal, parseRecipe, readWeek, suggestDishes, weekFrom } from "../src/index.ts";

const wednesday = new Date("2026-12-23T10:00:00Z"); // noon in Israel
const week = weekFrom(wednesday);
const group = (r: Recipe) => Object.entries(MEALS).find(([, names]) => names.includes(r.name))?.[0];

test("seven days in Israel time", () => {
  assert.deepEqual([week.length, week[0], week[6]!.date], [7, { date: "2026-12-23", weekday: 3 }, "2026-12-29"]);
  assert.equal(weekFrom(new Date("2026-12-23T19:30:00Z"))[0]!.date, "2026-12-24"); // 21:30 there: tonight's dinner is over
  assert.equal(weekFrom(new Date("2026-12-23T22:30:00Z"))[0]!.date, "2026-12-24"); // already Thursday there
  assert.equal(weekFrom(new Date("2026-12-31T12:00:00Z"))[1]!.date, "2027-01-01");
});
test("every suggested meal is in the dish book", () => {
  const names = new Set(IDEAS.map((i) => i.recipe.name));
  for (const n of Object.values(MEALS).flat()) assert.ok(names.has(n), n);
});
test("cookies are not dinner", () => {
  assert.equal(isMeal(parseRecipe("עוגיות\n2 כוסות קמח\nכוס סוכר\n2 ביצים")!), false);
  assert.equal(isMeal(parseRecipe("תבשיל\n500 גרם פרגיות\n2 כוסות אורז\n1 בצל")!), true);
  assert.equal(isMeal(findDish("עוגת גבינה")!), false);
});

test("a varied week, whatever the luck", () => {
  for (let s = 0; s < 200; s++) {
    const dates = week.map((d) => d.date);
    const got = suggestDishes({ week, planned: {}, dates, own: [], seed: String(s) });
    const names = Object.values(got).map((r) => r.name);
    assert.equal(new Set(names).size, 7, names.join());
    for (const d of week) assert.ok(d.weekday === 5 || group(got[d.date]!) !== "slow", `${d.weekday} ${got[d.date]!.name}`);
    assert.ok(names.filter((n) => MEALS.pasta!.includes(n)).length <= 3, names.join());
  }
});
test("respects what is planned, recent and turned down", () => {
  const monday = week.find((d) => d.weekday === 1)!.date, tuesday = week.find((d) => d.weekday === 2)!.date;
  for (let s = 0; s < 100; s++) {
    const got = suggestDishes({ week, planned: { [monday]: findDish("שקשוקה")! }, dates: [tuesday], own: [], recent: ["מוקפץ"], avoid: ["שניצל"], seed: String(s) });
    assert.deepEqual(Object.keys(got), [tuesday]);
    assert.ok(!["שקשוקה", "מוקפץ", "שניצל"].includes(got[tuesday]!.name));
  }
});
test("which days to cook on", () => {
  const days = daysToFill(week, [], 4).map((x) => week.find((d) => d.date === x)!.weekday);
  assert.deepEqual(days, [5, 0, 2, 3]);
  assert.equal(daysToFill(week, [week[0]!.date], 4).length, 3);
  assert.equal(daysToFill(week, week.map((d) => d.date), 4).length, 0);
});

test("asking for a plan", () => {
  for (const t of ["תכנון שבועי", "תוכנית שבועית", "תפריט שבועי", "תפריט לשבוע", "מה אוכלים השבוע?", "תתכנן לנו את השבוע", "השבוע"]) assert.equal(readWeek(t)?.type, "plan", t);
  assert.deepEqual(readWeek("תכנון שבועי 5 ארוחות"), { type: "plan", count: 5, servings: undefined });
  assert.deepEqual(readWeek("תכנון שבועי 3 ארוחות ל-6 סועדים"), { type: "plan", count: 3, servings: 6 });
  assert.deepEqual(readWeek("מה אוכלים היום?"), { type: "today" });
});
test("changing days", () => {
  assert.deepEqual(readWeek("תחליף את שלישי"), { type: "swap", weekday: 2 });
  assert.deepEqual(readWeek("תחליפי את יום ראשון"), { type: "swap", weekday: 0 });
  assert.deepEqual(readWeek("בלי רביעי"), { type: "clear", weekday: 3 });
  const set = (t: string, open = false) => { const w = readWeek(t, [], open); return w?.type === "set" ? w.days.map((d) => [d.weekday, d.dish && dishKey(d.dish.name) === dishKey(d.dish.name) ? d.dish.name : null]) : undefined; };
  assert.deepEqual(set("ראשון שקשוקה, שלישי פסטה בולונז, שישי חמין"), [[0, "שקשוקה"], [2, "פסטה בולונז"], [5, "חמין"]]);
  assert.deepEqual(set("ראשון: שקשוקה\nיום שני - שניצל\nברביעי בחוץ"), [[0, "שקשוקה"], [1, "שניצל"], [3, null]]);
  assert.deepEqual(set("תחליף את שלישי בפסטה בולונז"), [[2, "פסטה בולונז"]]);
  assert.deepEqual(set("רביעי לזניה", true), [[3, "לזניה"]]);
  assert.deepEqual(set("רביעי סופלה", true), [[3, null]]);
  assert.equal(readWeek("ראשון שקשוקה, שישי חמין ל-6")?.type === "set" && (readWeek("ראשון שקשוקה, שישי חמין ל-6") as { servings: number }).servings, 6);
});
test("groceries and single dinners are left alone", () => {
  for (const t of ["שני בצלים", "חלב, ביצים", "בשישי דגים מרוקאים, חלה וסלט גזר, ל-4", "שקשוקה ל-4", "בלי בצל", "תפריט", "רביעי סופלה"]) assert.equal(readWeek(t), undefined, t);
  assert.equal(readWeek("שני בצלים", [], true), undefined);
});
