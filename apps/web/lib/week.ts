import { randomBytes } from "node:crypto";
import { type Day, type Dish, type Recipe, daysToFill, dishKey, israelDate, suggestDishes, weekFrom } from "@muli/core";
import type pg from "pg";
import { addDish, dishCost, planRequest, rescale, savedRecipes, takeOffDay } from "./recipes.ts";

export interface PlannedDay extends Day { dish: Dish | null; suggested: boolean; listed: boolean }
const RECENT_DAYS = 14;
const KEEP_DAYS = 60;

export async function readPlan(db: pg.PoolClient, accountId: string, now = new Date()): Promise<PlannedDay[]> {
  const week = weekFrom(now);
  const { rows } = await db.query<{ date: string; dish: Dish; suggested: boolean; listed: boolean }>(
    "select to_char(day, 'YYYY-MM-DD') as date, dish, suggested, listed from meal_plans where account_id = $1 and day between $2 and $3",
    [accountId, week[0]!.date, week[6]!.date]);
  return week.map((d) => ({ dish: null, suggested: false, listed: false, ...rows.find((r) => r.date === d.date), ...d }));
}

export const cooking = (plan: PlannedDay[]) => plan.filter((d): d is PlannedDay & { dish: Dish } => d.dish !== null);
/** Dishes whose ingredients are not on the list yet. */
export const waiting = (plan: PlannedDay[]) => cooking(plan).filter((d) => !d.listed);

export async function dishOn(db: pg.PoolClient, accountId: string, plusDays: number, now = new Date()): Promise<Dish | undefined> {
  return (await db.query("select dish from meal_plans where account_id = $1 and day = $2", [accountId, israelDate(now, plusDays).date])).rows[0]?.dish;
}

/** Changes one day. If its old dish was already on the list, those ingredients come off. */
export async function setDay(db: pg.PoolClient, accountId: string, date: string, dish: Dish | null, suggested = false): Promise<void> {
  await takeOffDay(db, accountId, date);
  if (!dish) { await db.query("delete from meal_plans where account_id = $1 and day = $2", [accountId, date]); return; }
  await db.query(
    `insert into meal_plans (account_id, day, dish, suggested) values ($1,$2,$3,$4)
     on conflict (account_id, day) do update set dish = excluded.dish, suggested = excluded.suggested, listed = false`,
    [accountId, date, JSON.stringify(dish), suggested]);
}

export async function setRecipe(db: pg.PoolClient, accountId: string, date: string, recipe: Recipe, suggested = false): Promise<void> {
  const [dish] = await planRequest(db, accountId, { dishes: [recipe] });
  // What they already said about their kitchen this week goes for the new dish too.
  const others = waiting(await readPlan(db, accountId)).filter((d) => d.date !== date).map((d) => d.dish);
  const have = dish!.recipe.ingredients.map((i) => i.key).filter((key) => {
    const said = others.find((o) => o.recipe.ingredients.some((i) => i.key === key));
    return said ? said.have.includes(key) : dish!.have.includes(key);
  });
  await setDay(db, accountId, date, { ...dish!, have }, suggested);
  if (suggested) return;
  // They chose something Muli had suggested for another day, so that day gets a new idea.
  const same = waiting(await readPlan(db, accountId)).filter((d) => d.suggested && d.date !== date && dishKey(d.dish.recipe.name) === dishKey(recipe.name));
  await suggest(db, accountId, same.map((d) => d.date));
}

/** Suggests dishes for these days. A dish that is there now counts as turned down. */
export async function suggest(db: pg.PoolClient, accountId: string, dates: string[]): Promise<void> {
  if (!dates.length) return;
  const plan = await readPlan(db, accountId);
  const recent = (await db.query("select dish->'recipe'->>'name' as name from meal_plans where account_id = $1 and day < $2 and day > $2::date - $3::int", [accountId, plan[0]!.date, RECENT_DAYS]))
    .rows.map((r) => r.name as string);
  const now = cooking(plan);
  const found = suggestDishes({
    week: plan, dates, recent, seed: randomBytes(6).toString("hex"),
    own: (await savedRecipes(db, accountId)).map((s) => s.recipe),
    planned: Object.fromEntries(now.filter((d) => !dates.includes(d.date)).map((d) => [d.date, d.dish.recipe])),
    avoid: now.filter((d) => dates.includes(d.date)).map((d) => d.dish.recipe.name),
  });
  for (const [date, recipe] of Object.entries(found)) await setRecipe(db, accountId, date, recipe, true);
  await db.query("delete from meal_plans where account_id = $1 and day < $2::date - $3::int", [accountId, plan[0]!.date, KEEP_DAYS]);
}

/** Tops the week up to this many dinners, and leaves what is planned. */
export async function fillWeek(db: pg.PoolClient, accountId: string, count: number): Promise<void> {
  const plan = await readPlan(db, accountId);
  await suggest(db, accountId, daysToFill(plan, cooking(plan).map((d) => d.date), count));
}

/** Other ideas for everything Muli suggested. What the person chose, or already listed, stays. */
export async function suggestAgain(db: pg.PoolClient, accountId: string): Promise<void> {
  await suggest(db, accountId, waiting(await readPlan(db, accountId)).filter((d) => d.suggested).map((d) => d.date));
}

/** Changes how many people, for one day or for all that are not on the list yet. */
export async function setServings(db: pg.PoolClient, accountId: string, servings: number, date?: string): Promise<void> {
  const plan = await readPlan(db, accountId);
  for (const d of date ? cooking(plan).filter((d) => d.date === date) : waiting(plan)) await setDay(db, accountId, d.date, rescale([d.dish], servings)[0]!, d.suggested);
}

/** Marks things as already at home, or as run out, in every dish that is not on the list yet. */
export async function setHave(db: pg.PoolClient, accountId: string, keys: string[], have: boolean): Promise<void> {
  for (const d of waiting(await readPlan(db, accountId))) {
    const mine = d.dish.recipe.ingredients.map((i) => i.key).filter((k) => keys.includes(k));
    if (!mine.length) continue;
    const next = have ? [...new Set([...d.dish.have, ...mine])] : d.dish.have.filter((k) => !mine.includes(k));
    await db.query("update meal_plans set dish = $3 where account_id = $1 and day = $2", [accountId, d.date, JSON.stringify({ ...d.dish, have: next })]);
  }
}

/** Puts every waiting dish on the list. Safe to repeat: a listed day is never added twice. */
export async function listPlan(db: pg.PoolClient, accountId: string): Promise<number> {
  const days = waiting(await readPlan(db, accountId));
  for (const d of days) {
    await addDish(db, accountId, d.dish, d.date);
    await db.query("update meal_plans set listed = true where account_id = $1 and day = $2", [accountId, d.date]);
  }
  return days.length;
}

export async function weekPage(db: pg.PoolClient, accountId: string) {
  const plan = await readPlan(db, accountId);
  const dishes = waiting(plan).map((d) => d.dish);
  return {
    days: plan,
    own: (await savedRecipes(db, accountId)).map((s) => s.recipe.name),
    total: dishes.length ? await dishCost(db, accountId, dishes) : undefined,
  };
}
export type WeekState = Awaited<ReturnType<typeof weekPage>>;
