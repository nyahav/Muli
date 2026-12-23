import assert from "node:assert/strict";
import { test } from "node:test";
import {
  IDEAS, ITEM_NAMES, type Need, addNeed, combine, findDish, formatAmount, formatCooking, likelyAtHome, looksLikeRecipe,
  parseIngredient, parseRecipe, planDish, readRecipe, readRecipeRequest, recipeText, shoppingFor, toBuy,
} from "../src/index.ts";

const read = (line: string) => { const i = parseIngredient(line); return i && [i.name, i.quantity, i.unit]; };

test("ingredient lines as people write them", () => {
  const cases: [string, unknown][] = [
    ["2 כוסות קמח לבן מנופה", ["קמח", 2, "cup"]],
    ["קמח - 500 גרם", ["קמח", 500, "g"]],
    ["1/2 כפית כמון", ["כמון", 0.5, "tsp"]],
    ["1½ כוסות סוכר", ["סוכר", 1.5, "cup"]],
    ["1 1/2 כוסות חלב", ["חלב", 1.5, "cup"]],
    ["כוס וחצי אורז", ["אורז", 1.5, "cup"]],
    ["2 וחצי כוסות מים פושרים", undefined],
    ["3 שיני שום כתושות", ["שום", 3, "clove"]],
    ["2-3 עגבניות בשלות", ["עגבניות", 3, "piece"]],
    ["1 בצל גדול קצוץ דק", ["בצל", 1, "piece"]],
    ["• בצל אחד", ["בצל", 1, "piece"]],
    ["ביצה", ["ביצים", null, "piece"]],
    ["קורט מלח", ["מלח", null, "pinch"]],
    ["פלפל לפי הטעם", ["פלפל שחור", null, "piece"]],
    ["2 פלפלים אדומים", ["פלפל אדום", 2, "piece"]],
    ["מיץ מחצי לימון", ["לימונים", null, "piece"]],
    ["3 כפות מיץ לימון", ["לימונים", 3, "spoon"]],
    ["500 גרם בשר בקר טחון", ["בשר טחון", 500, "g"]],
    ["קופסה (400 גרם) עגבניות מרוסקות", ["עגבניות מרוסקות", 400, "g"]],
    ["400 מ\"ל קרם קוקוס", ["חלב קוקוס", 400, "ml"]],
    ["4 תפוחי אדמה בינוניים", ["תפוחי אדמה", 4, "piece"]],
    ["תפוח אדמה אחד", ["תפוחי אדמה", 1, "piece"]],
    ["חלב מרוכז 1 קופסה", ["חלב מרוכז", 1, "can"]],
    ["כפית סודה לשתייה", ["סודה לשתייה", 1, "tsp"]],
    ["1 ק\"ג פילה דג", ["דגים", 1, "kg"]],
    ["1 קופסה (400 גרם) גרגירי חומוס", ["חומוס בקופסה", 400, "g"]],
    ["כוס גרגירי חומוס", ["חומוס יבש", 1, "cup"]],
    ["שמן לטיגון", ["שמן", null, "piece"]],
  ];
  for (const [line, want] of cases) assert.deepEqual(read(line), want, line);
});

const PASTED = `*עוגיות טחינה של סבתא* 🍪
מתכון ל-6 מנות

מצרכים:
2 כוסות קמח
200 גרם חמאה, רכה
¾ כוס סוכר
1 כוס טחינה גולמית
כפית אבקת אפייה
מלח ופלפל
לציפוי:
2 כפות סוכר
אופן ההכנה:
1. מערבבים 2 כוסות קמח עם הכול
2. אופים 12 דקות`;

test("a pasted recipe", () => {
  assert.ok(looksLikeRecipe(PASTED));
  const r = parseRecipe(PASTED)!;
  assert.match(r.name, /^עוגיות טחינה של סבתא/);
  assert.equal(r.servings, 6);
  const amount = Object.fromEntries(r.ingredients.map((i) => [i.key, i.quantity]));
  assert.equal(amount["קמח"], 2);
  assert.equal(amount["חמאה"], 200);
  assert.equal(amount["אבקת אפייה"], 1);
  assert.ok("מלח" in amount && "פלפל שחור" in amount);
  assert.equal(r.ingredients.length, 7, r.ingredients.map((i) => i.name).join());
  assert.match(r.steps!, /מערבבים/);
});
test("a title without the word recipe", () => {
  assert.equal(parseRecipe("קארי של דנה - מתכון קל\nל-4-6 מנות\nמצרכים:\n2 בטטות")!.name, "קארי של דנה");
  assert.equal(parseRecipe("קארי של דנה\nל-4-6 מנות\nמצרכים:\n2 בטטות")!.servings, 6);
});
test("a recipe without headings", () => {
  const r = parseRecipe("פנקייק מהיר\n2 כוסות קמח\n2 ביצים\nכוס חלב\nכף סוכר")!;
  assert.deepEqual([r.name, r.servings, r.servingsKnown, r.ingredients.length], ["פנקייק מהיר", 4, false, 4]);
  assert.equal(parseRecipe("2 כוסות קמח\n2 ביצים\nכוס חלב")!.name, "מתכון בלי שם");
});
test("shopping lists are not recipes", () => {
  for (const t of ["חלב 2\nביצים\nלחם\n2 קילו עגבניות", "חלב, ביצים, לחם", "קמח 1 קילו\nסוכר\nשמן\nאורז 2"]) assert.equal(looksLikeRecipe(t), false, t);
});
test("editing a recipe as text loses nothing", () => {
  for (const { recipe } of IDEAS) {
    const again = parseRecipe(recipeText(recipe))!;
    assert.equal(again.name, recipe.name);
    assert.equal(again.servings, recipe.servings);
    assert.deepEqual(again.ingredients.map((i) => [i.key, i.unit]), recipe.ingredients.map((i) => [i.key, i.unit]), recipe.name);
  }
});

test("every idea is made of things we can buy", () => {
  assert.ok(IDEAS.length >= 35);
  const known = new Set(ITEM_NAMES);
  for (const { recipe } of IDEAS) for (const i of recipe.ingredients) {
    assert.ok(known.has(i.key), `${recipe.name}: ${i.name}`);
    assert.ok(i.quantity !== null || likelyAtHome(recipe).includes(i.key), `${recipe.name}: how much ${i.name}?`);
  }
});

test("asking for dishes", () => {
  const ask = (t: string) => { const r = readRecipeRequest(t); return r && [r.dishes.map((d) => d.name), r.servings, r.rest, r.unknown]; };
  assert.deepEqual(ask("בשישי דגים מרוקאים, חלה וסלט גזר, ל-4"), [["דגים מרוקאים", "סלט גזר"], 4, ["חלה"], undefined]);
  assert.deepEqual(ask("שקשוקה"), [["שקשוקה"], undefined, [], undefined]);
  assert.deepEqual(ask("שקשוקה ל-6"), [["שקשוקה"], 6, [], undefined]);
  assert.deepEqual(ask("להכין שניצל ופירה לארבעה"), [["שניצל", "פירה"], 4, [], undefined]);
  assert.deepEqual(ask("מתכון לפנקייק"), [["פנקייק"], undefined, [], undefined]);
  assert.deepEqual(ask("מתכון לסופלה"), [[], undefined, [], "סופלה"]);
  assert.deepEqual(ask("חלב, שקשוקה ל-3 אנשים"), [["שקשוקה"], 3, ["חלב"], undefined]);
});
test("groceries are not dishes", () => {
  for (const t of ["שניצל", "חלב 2, ביצים ועגבניות", "אורז", "פיצה", "2 קילו עגבניות", "קוסקוס 2"]) assert.equal(readRecipeRequest(t), undefined, t);
});

const need = (name: string, quantity: number, unit: Need["unit"]): Need => ({ name, quantity, unit });
test("from spoons to shopping", () => {
  const buy = (line: string, factor = 1) => { const n = toBuy(parseIngredient(line)!, factor); return [n.quantity, n.unit]; };
  assert.deepEqual(buy("2 כוסות קמח"), [280, "g"]);
  assert.deepEqual(buy("כוס חלב", 2), [480, "ml"]);
  assert.deepEqual(buy("3 כפות מיץ לימון"), [1, "piece"]);
  assert.deepEqual(buy("5 שיני שום"), [0.5, "piece"]);
  assert.equal(formatAmount(need("שום", 0.5, "piece")), "× 1");
});
test("two dishes are added up before rounding", () => {
  const list = shoppingFor([planDish(findDish("שקשוקה")!, 2), planDish(findDish("סלט ישראלי")!, 2)]);
  const get = (k: string) => { const i = list.find((x) => x.key === k); return i && [i.quantity, i.unit]; };
  assert.deepEqual(get("עגבניות"), [6, "piece"]); // 4 + 2
  assert.deepEqual(get("פלפל אדום"), [1, "piece"]); // half and half
  assert.equal(get("מלח"), undefined); // most kitchens have it
});
test("adding to what is already on the list", () => {
  assert.deepEqual(addNeed(need("קמח", 1, "unit"), need("קמח", 280, "g")), { quantity: 280, unit: "g" });
  assert.deepEqual(addNeed(need("חלב", 2, "unit"), need("חלב", 480, "ml")), { quantity: 2.48, unit: "l" });
  assert.deepEqual(addNeed(need("עגבניות", 1, "unit"), need("עגבניות", 5, "piece")), { quantity: 1.6, unit: "kg" });
  assert.deepEqual(addNeed(need("עגבניות", 4, "unit"), need("עגבניות", 5, "piece")), { quantity: 9, unit: "piece" });
  assert.deepEqual(addNeed(need("ביצים", 1, "unit"), need("ביצים", 8, "piece")), { quantity: 20, unit: "piece" });
  assert.deepEqual(addNeed(need("אורז", 1, "kg"), need("אורז", 400, "g")), { quantity: 1.4, unit: "kg" });
});
test("taking a dish off again", () => {
  assert.deepEqual(combine(need("אורז", 1.4, "kg"), need("אורז", 400, "g"), -1), { quantity: 1, unit: "kg" });
  assert.deepEqual(combine(need("עגבניות", 1.6, "kg"), need("עגבניות", 5, "piece"), -1), { quantity: 1, unit: "kg" });
});
test("pantry guesses need small amounts", () => {
  const r = parseRecipe("לחם\nמצרכים:\n1 ק\"ג קמח\nכף סוכר\nליטר שמן\nמלח")!;
  assert.deepEqual(likelyAtHome(r), ["סוכר", "מלח"]);
});
test("amounts a cook can read", () => {
  const show = (line: string, f = 1) => formatCooking(parseIngredient(line)!, f);
  assert.deepEqual([show("3 כוסות קמח", 0.5), show("כף סוכר"), show("חצי כפית כמון"), show("1 בצל", 1.5), show("600 גרם אורז", 2), show("מלח")],
    ["1½ כוסות", "כף", "½ כפית", "1½", '1.2 ק"ג', ""]);
});
test("recipes from the network are checked", () => {
  const good = findDish("שקשוקה")!;
  assert.equal(readRecipe(good)!.ingredients.length, good.ingredients.length);
  assert.equal(readRecipe({ ...good, servings: 0 }), undefined);
  assert.equal(readRecipe({ ...good, ingredients: [{ name: "מלח", unit: "toString", quantity: 1 }] }), undefined);
  assert.equal(readRecipe({ ...good, ingredients: [{ name: "מלח", unit: "g", quantity: "1" }] }), undefined);
  assert.equal(readRecipe(null), undefined);
});
