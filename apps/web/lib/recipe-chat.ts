import {
  type Dish, IDEAS, MAX_SERVINGS, type Recipe, countItems, findExact, formatItem, factorOf, formatCooking, looksLikeRecipe, normalize, parseItems, parseRecipe, readRecipeRequest, shoppingFor, leftOut } from "@muli/core";
import type pg from "pg";
import { shekels } from "./prices.ts";
import { type Draft, addDish, dishCost, dropDraft, planRequest, readDraft, rescale, savedRecipes, writeDraft } from "./recipes.ts";

// One recipe conversation: suggest, ask what is already at home, and add only after a yes.

export interface RecipeAnswer {
  text?: string;
  buttons?: { id: string; title: string }[];
  /** Ordinary groceries from the same message. */
  groceries?: string;
  /** The list changed, so show it. */
  added?: boolean;
  /** The shared list it is about. Missing for the private one. */
  list?: Draft["list"];
  /** Offer a button to this page. */
  page?: "recipes" | "week" | "deals" | "history";
}

const YES = /^(כן|להוסיף|תוסיף|תוסיפי|תוסיפו|הוסף|יאללה|אישור|מאשרת?|סבבה|אוקיי|אוקי|ok)( את)?( לרשימה| הכול| הכל)?$/;
const NO = /^(לא|לא עכשיו|לא תודה|עזוב|עזבי|ביטול|בטל|בטלי|תבטל|תבטלי)$/;
const HAVE = /^(?:כבר )?(?:יש(?: כבר)?(?: לי| לנו)?(?: כבר)?(?: בבית)?|בלי)\s+(?!לכם|להם|בסופר)(.+)$/;
const MISSING = /^(?:אין|נגמר|נגמרה|נגמרו|חסר|חסרה|חסרים)(?: לי| לנו)?(?: בבית)?\s+(.+)$/;
const PEOPLE = new RegExp(`^(?:ל-?\\s*)?(\\d{1,2})(?:\\s*(?:סועדים|אנשים|מנות|איש|נפשות))?$`);
const BROWSE = /^(ה?מתכונים( שלי)?|מתכון( חדש)?|מה לבשל( היום)?|מה מבשלים( היום)?|רעיונות( לארוחה)?)$/;

type Answer = { type: "yes" } | { type: "no" } | { type: "people"; people: number } | { type: "have" | "missing"; words: string };

/** Reads a reply to an open question about a dish or a week. */
export function readAnswer(t: string): Answer | undefined {
  if (YES.test(t)) return { type: "yes" };
  if (NO.test(t)) return { type: "no" };
  const people = Number(t.match(PEOPLE)?.[1]);
  if (people >= 1 && people <= MAX_SERVINGS) return { type: "people", people };
  const have = t.match(HAVE)?.[1], missing = t.match(MISSING)?.[1];
  return have ? { type: "have", words: have } : missing ? { type: "missing", words: missing } : undefined;
}

/** Which ingredients of these dishes were named in "ביצים ובצל". */
export function saidKeys(dishes: Dish[], words: string): string[] {
  const known = new Set(dishes.flatMap((d) => d.recipe.ingredients.map((i) => i.key)));
  return parseItems(words.replace(/^את /, "")).map((i) => [i.key, findExact(i.name.replace(/^ה/, ""))?.name].find((k) => k && known.has(k))).filter((k): k is string => !!k);
}

/** Undefined when the message has nothing to do with recipes. */
export async function recipeChat(db: pg.PoolClient, accountId: string, message: string, list?: Draft["list"]): Promise<RecipeAnswer | undefined> {
  const t = normalize(message);
  const draft = await readDraft(db, accountId);
  // "כן" answers whatever was asked. With a list's name in front, only a question about that list.
  const said = draft?.kind === "recipe" && (!list || list.id === draft.list?.id) ? readAnswer(t) : undefined;
  if (draft && said) {
    if (said.type === "yes") return add(db, accountId, draft);
    if (said.type === "no") return cancel(db, accountId);
    if (said.type === "people") {
      const { people } = said;
      await db.query("update accounts set servings = $2 where id = $1", [accountId, people]);
      return show(db, accountId, await writeDraft(db, accountId, rescale(draft.dishes, people), "recipe", draft.list), true);
    }
    const keys = saidKeys(draft.dishes, said.words);
    if (keys.length) {
      const dishes = draft.dishes.map((d) => ({ ...d, have: said.type === "have" ? [...new Set([...d.have, ...keys])] : d.have.filter((k) => !keys.includes(k)) }));
      return show(db, accountId, await writeDraft(db, accountId, dishes, "recipe", draft.list), true);
    }
  }
  const own = (await savedRecipes(db, accountId)).map((r) => r.recipe);
  if (BROWSE.test(t)) return browse(db, accountId, own);
  if (looksLikeRecipe(message)) {
    const recipe = parseRecipe(message);
    if (!recipe) return { text: "ראיתי שזה מתכון, אבל לא מצאתי בו רשימת מצרכים. אפשר לשלוח רק את המצרכים?" };
    const dishes = await planRequest(db, accountId, { dishes: [recipe] });
    return show(db, accountId, await writeDraft(db, accountId, dishes, "recipe", list), recipe.servingsKnown === true);
  }
  const request = readRecipeRequest(message, own);
  if (!request) return undefined;
  if (request.unknown) {
    return { page: "recipes", text: `אני עוד לא מכירה מתכון ל${/^[a-z0-9]/i.test(request.unknown) ? "-" : ""}${request.unknown}. אפשר להדביק כאן מתכון עם המצרכים, ואהפוך אותו לרשימת קניות.` };
  }
  const dishes = await planRequest(db, accountId, request);
  const answer = await show(db, accountId, await writeDraft(db, accountId, dishes, "recipe", list), request.servings !== undefined);
  return { ...answer, ...(request.rest.length && { groceries: request.rest.join("\n") }) };
}

export async function recipeButton(db: pg.PoolClient, accountId: string, id: string): Promise<RecipeAnswer | undefined> {
  const [, action, code] = id.match(/^recipe:(add|no):(\w+)$/) ?? [];
  if (!action) return undefined;
  const draft = await readDraft(db, accountId);
  if (draft?.code !== code) return { text: "הכפתור הזה כבר לא בתוקף. אפשר לכתוב שוב מה מבשלים." };
  return action === "add" ? add(db, accountId, draft!) : cancel(db, accountId);
}

async function add(db: pg.PoolClient, accountId: string, draft: Draft): Promise<RecipeAnswer> {
  for (const d of draft.dishes) await addDish(db, accountId, d, null, draft.list);
  await dropDraft(db, accountId);
  return { added: true, list: draft.list, text: `הוספתי את המצרכים ל${names(draft.dishes)}. ${draft.dishes.length === 1 ? "המתכון שמור" : "המתכונים שמורים"} אצלכם.` };
}

async function cancel(db: pg.PoolClient, accountId: string): Promise<RecipeAnswer> {
  await dropDraft(db, accountId);
  return { text: "בסדר, לא הוספתי כלום." };
}

const title = (d: Dish) => `${d.recipe.name} ל-${d.servings}`;
const names = (dishes: Dish[]) => dishes.map((d) => title(d)).join(", ").replace(/, ([^,]*)$/, " ו$1");

async function show(db: pg.PoolClient, accountId: string, { code, dishes, list }: Draft, servingsSaid: boolean): Promise<RecipeAnswer> {
  const items = shoppingFor(dishes);
  const have = [...new Set(dishes.flatMap((d) => d.recipe.ingredients.filter((i) => d.have.includes(i.key)).map((i) => i.name)))];
  const lines = [`*${names(dishes)}*${dishes.every((d) => d.recipe.source === "idea") ? " (הצעה של מלי)" : ""}`];
  if (!items.length) lines.push("הכול כבר בבית. אין מה לקנות.");
  else {
    // One dish: amounts as a cook says them. Several: what to buy in total.
    const only = dishes.length === 1 ? dishes[0]! : undefined;
    const rows = only
      ? only.recipe.ingredients.filter((i) => !only.have.includes(i.key)).map((i) => { const a = formatCooking(i, factorOf(only)); return `${a ? `${a} ` : ""}${i.name}`; })
      : items.map((i) => formatItem(i));
    lines.push(`\n*לקנות, ${countItems(items.length)}:*`, rows.length <= 16 ? rows.join("\n") : rows.join(" · "));
  }
  if (have.length) lines.push(`\n*לא בקנייה, כי יש בבית:* ${have.join(", ")}.`);
  const cost = items.length ? await dishCost(db, accountId, dishes) : undefined;
  if (cost?.priced) {
    const without = leftOut(cost);
    lines.push(`\nהקנייה הזו: בערך *${shekels(Math.round(cost.total))}*${without.length ? `, בלי ${without.join(", ")}` : ""}.`);
  }
  const example = [items[0] && `"יש ${items[0].name}"`, have[0] && `"אין ${have[0]}"`].filter(Boolean).join(" או ");
  if (example) lines.push(`לא מדויק? כתבו ${example}.`);
  if (!servingsSaid) lines.push(`לכמות אחרת כתבו "ל-${dishes[0]!.servings === 6 ? 4 : 6}".`);
  lines.push(`\nלהוסיף ל${list ? `״${list.name}״` : "רשימה"}? אפשר גם לכתוב "כן".`);
  return { text: lines.join("\n"), buttons: [{ id: `recipe:add:${code}`, title: "להוסיף לרשימה" }, { id: `recipe:no:${code}`, title: "לא עכשיו" }] };
}

/** Five dishes with what they cost. The rest are on the page. */
async function browse(db: pg.PoolClient, accountId: string, own: Recipe[]): Promise<RecipeAnswer> {
  const mine = own.slice(0, 2);
  const ideas = IDEAS.map((i) => i.recipe).filter((r) => !own.some((o) => o.name === r.name));
  // A different handful every day.
  const day = Math.floor(Date.now() / 86_400_000);
  const today = [...new Set([0, 1, 2, 3, 4].map((i) => ideas[(day * 5 + i) % ideas.length]!))].slice(0, 5 - mine.length);
  const lines = async (recipes: Recipe[]) => {
    const out: string[] = [];
    for (const dish of await planRequest(db, accountId, { dishes: recipes })) {
      const cost = await dishCost(db, accountId, [dish]);
      out.push(`${title(dish)}${cost?.priced && !leftOut(cost).length ? `, בערך ${shekels(Math.round(cost.total))}` : ""}`); // no price beats half a price
    }
    return out.join("\n");
  };
  return {
    page: "recipes",
    text: [mine.length && `*המתכונים שלכם:*\n${await lines(mine)}`, `🍳 *רעיונות להיום:*\n${await lines(today)}`,
      `כתבו שם של מנה, למשל "${today[0]!.name}", ואכין רשימת קניות. אפשר גם להדביק כאן מתכון משלכם.`].filter(Boolean).join("\n\n"),
  };
}
