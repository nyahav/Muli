import { DAY_NAMES, type Dish, MAX_SERVINGS, type WeekMessage, countItems, eatingOut, factorOf, formatCooking, normalize, readWeek, shoppingFor, shortDate } from "@muli/core";
import type pg from "pg";
import { shekels } from "./prices.ts";
import { type RecipeAnswer, readAnswer, saidKeys } from "./recipe-chat.ts";
import { dishCost, dropDraft, readDraft, savedRecipes, writeDraft } from "./recipes.ts";
import { cooking, dishOn, fillWeek, listPlan, readPlan, setDay, setHave, setRecipe, setServings, suggest, suggestAgain, waiting } from "./week.ts";

// Planning a week in chat. The plan is saved as it changes, and the list changes only after a yes.

const DINNERS = 4;

/** Undefined when the message has nothing to do with the week. */
export async function weekChat(db: pg.PoolClient, accountId: string, message: string): Promise<RecipeAnswer | undefined> {
  const open = (await readDraft(db, accountId))?.kind === "week";
  const plan = await readPlan(db, accountId);
  if (open) {
    const answer = readAnswer(normalize(message));
    if (answer?.type === "yes") return add(db, accountId);
    if (answer?.type === "no") return later(db, accountId);
    if (answer?.type === "people") {
      await db.query("update accounts set servings = $2 where id = $1", [accountId, answer.people]);
      await setServings(db, accountId, answer.people);
      return show(db, accountId);
    }
  }
  const own = (await savedRecipes(db, accountId)).map((s) => s.recipe);
  const said = readWeek(message, own, open || cooking(plan).length > 0);
  if (said) return change(db, accountId, said);
  if (open) {
    // After the days, so "בלי רביעי" is a day and "בלי בצל" is an onion.
    const answer = readAnswer(normalize(message));
    if (answer?.type === "have" || answer?.type === "missing") {
      const keys = saidKeys(waiting(plan).map((d) => d.dish), answer.words);
      if (keys.length) { await setHave(db, accountId, keys, answer.type === "have"); return show(db, accountId); }
    }
  }
  return undefined;
}

async function change(db: pg.PoolClient, accountId: string, said: WeekMessage): Promise<RecipeAnswer | undefined> {
  const plan = await readPlan(db, accountId);
  const on = (weekday: number) => plan.find((d) => d.weekday === weekday)!;
  switch (said.type) {
    case "today": case "tomorrow": {
      const dish = await dishOn(db, accountId, said.type === "today" ? 0 : 1);
      return dish && { text: tonight(dish) };
    }
    case "plan": {
      if (said.servings && said.servings <= MAX_SERVINGS) {
        await db.query("update accounts set servings = $2 where id = $1", [accountId, said.servings]);
        await setServings(db, accountId, said.servings);
      }
      if (said.count || !cooking(plan).length) await fillWeek(db, accountId, said.count ?? DINNERS);
      return show(db, accountId);
    }
    case "swap": {
      const day = on(said.weekday);
      await suggest(db, accountId, [day.date]);
      return show(db, accountId, day.listed ? "הורדתי מהרשימה את המצרכים של המנה הקודמת." : undefined);
    }
    case "clear": {
      const day = on(said.weekday);
      if (!day.dish) return { text: `ביום ${DAY_NAMES[said.weekday]} אין כלום בתוכנית.` };
      await setDay(db, accountId, day.date, null);
      return show(db, accountId, day.listed ? `הורדתי מהרשימה את המצרכים ל${day.dish.recipe.name}.` : undefined);
    }
    case "set": {
      if (said.servings) await db.query("update accounts set servings = $2 where id = $1", [accountId, said.servings]);
      const unknown: string[] = [];
      for (const d of said.days) {
        if (d.dish) await setRecipe(db, accountId, on(d.weekday).date, d.dish);
        else if (eatingOut(d.asked)) await setDay(db, accountId, on(d.weekday).date, null);
        else unknown.push(d.asked);
      }
      if (said.servings) await setServings(db, accountId, said.servings);
      return show(db, accountId, unknown.length ? `אני עוד לא מכיר: ${unknown.join(", ")}. אפשר להדביק כאן את המתכון, ואז לשבץ אותו.` : undefined);
    }
  }
}

export async function weekButton(db: pg.PoolClient, accountId: string, id: string): Promise<RecipeAnswer | undefined> {
  const [, action, code] = id.match(/^week:(add|again|no):(\w+)$/) ?? [];
  if (!action) return undefined;
  const draft = await readDraft(db, accountId);
  if (draft?.code !== code) return { text: 'הכפתור הזה כבר לא בתוקף. כתבו "תוכנית שבועית" כדי לראות את התוכנית.' };
  if (action === "add") return add(db, accountId);
  if (action === "no") return later(db, accountId);
  await suggestAgain(db, accountId);
  return show(db, accountId);
}

async function add(db: pg.PoolClient, accountId: string): Promise<RecipeAnswer> {
  const count = await listPlan(db, accountId);
  await dropDraft(db, accountId);
  return { added: true, text: `הוספתי את המצרכים ל${count === 1 ? "ארוחה אחת" : `-${count} ארוחות`}. ביום עצמו אפשר לשאול "מה אוכלים היום".` };
}

async function later(db: pg.PoolClient, accountId: string): Promise<RecipeAnswer> {
  await dropDraft(db, accountId);
  return { text: 'בסדר. התוכנית שמורה, והרשימה לא השתנתה. כתבו "תוכנית שבועית" כדי לחזור אליה.' };
}

async function show(db: pg.PoolClient, accountId: string, note?: string): Promise<RecipeAnswer> {
  const plan = await readPlan(db, accountId);
  const planned = cooking(plan), open = waiting(plan);
  const lines = note ? [note, ""] : [];
  if (!planned.length) {
    await dropDraft(db, accountId);
    return { page: "week", text: [...lines, 'השבוע ריק. כתבו "תכנון שבועי" ואציע ארוחות, או למשל "ראשון שקשוקה, שלישי פסטה בולונז".'].join("\n") };
  }
  lines.push("*התוכנית לשבוע:*", ...planned.map((d) => `• ${DAY_NAMES[d.weekday]} ${shortDate(d.date)}: ${d.dish.recipe.name} ל-${d.dish.servings}${d.listed && open.length ? " (ברשימה)" : ""}`));
  if (!open.length) {
    await dropDraft(db, accountId);
    return { page: "week", text: [...lines, "\nהמצרכים כבר נוספו לרשימה."].join("\n") };
  }
  const dishes = open.map((d) => d.dish), items = shoppingFor(dishes);
  const cost = await dishCost(db, accountId, dishes);
  const without = cost ? [...cost.ask, ...cost.missing] : [];
  lines.push(`\n*לקנות:* ${countItems(items.length)}${cost?.priced ? `, בערך *${shekels(Math.round(cost.total))}*${without.length ? ` בלי ${without.join(", ")}` : ""}` : ""}.`);
  const have = [...new Set(dishes.flatMap((d) => d.recipe.ingredients.filter((i) => d.have.includes(i.key)).map((i) => i.name)))];
  if (have.length) lines.push(`*לא בקנייה, כי יש בבית:* ${have.join(", ")}.`);
  const first = DAY_NAMES[open[0]!.weekday], last = DAY_NAMES[open.at(-1)!.weekday];
  lines.push(`\nלשינוי כתבו "תחליף את ${first}", "${last} שקשוקה", "בלי ${last}" או "יש ביצים".`, 'להוסיף לרשימה? אפשר גם לכתוב "כן".');
  const { code } = await writeDraft(db, accountId, [], "week");
  return {
    text: lines.join("\n"),
    buttons: [{ id: `week:add:${code}`, title: "להוסיף לרשימה" }, ...(open.some((d) => d.suggested) ? [{ id: `week:again:${code}`, title: "להציע אחרת" }] : []), { id: `week:no:${code}`, title: "לא עכשיו" }],
  };
}

function tonight(d: Dish): string {
  const items = d.recipe.ingredients.map((i) => `• ${`${formatCooking(i, factorOf(d))} ${i.name}`.trim()}`);
  return [`*${d.recipe.name} ל-${d.servings}*`, items.join("\n"), d.recipe.steps && `*אופן ההכנה:*\n${d.recipe.steps.slice(0, 2500)}`].filter(Boolean).join("\n\n");
}
