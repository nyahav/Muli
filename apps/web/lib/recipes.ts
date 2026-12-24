import { randomBytes } from "node:crypto";
import {
  type Dish, type Need, type Recipe, type RecipeRequest, type Total, addNeed, basketTotal, combine, dishKey, factorOf, findDepartment, OTHER, planDish, shoppingFor, toBuy,
} from "@muli/core";
import type pg from "pg";
import { AGAIN, activeBasketId, matcher, places } from "./basket.ts";
import { pool } from "./db.ts";

const MAX_RECIPES = 200;
const WHOLE = 8; // a cake for 10 stays a whole cake when 4 people come

export interface Saved { id: string; recipe: Recipe }
interface Part extends Need { key: string }

export async function savedRecipes(db: pg.PoolClient, accountId: string): Promise<Saved[]> {
  return (await db.query("select id, recipe from recipes where account_id = $1 order by updated_at desc", [accountId])).rows;
}

/** Saves by name. With an id, replaces that recipe even if its name changed. */
export async function saveRecipe(db: pg.PoolClient, accountId: string, recipe: Recipe, id?: string): Promise<void> {
  const key = dishKey(recipe.name);
  if (id) await db.query("delete from recipes where account_id = $1 and id = $2 and name_key <> $3", [accountId, id, key]);
  await db.query(
    `insert into recipes (account_id, name_key, recipe)
     select $1, $2, $3 where exists (select 1 from recipes where account_id = $1 and name_key = $2) or (select count(*) from recipes where account_id = $1) < ${MAX_RECIPES}
     on conflict (account_id, name_key) do update set recipe = excluded.recipe, updated_at = now()`, [accountId, key, JSON.stringify(recipe)]);
}

export async function deleteRecipe(db: pg.PoolClient, accountId: string, id: string): Promise<void> {
  await db.query("delete from recipes where account_id = $1 and id = $2", [accountId, id]);
}

export async function usualServings(db: pg.PoolClient, accountId: string): Promise<number | null> {
  return (await db.query("select servings from accounts where id = $1", [accountId])).rows[0]?.servings ?? null;
}

/** Puts a dish in the basket and saves its recipe. Adding it again replaces the earlier amounts. */
export async function addDish(db: pg.PoolClient, accountId: string, dish: Dish, planDay: string | null = null, list?: { id: string }): Promise<number> {
  const basket = await activeBasketId(db, accountId, list);
  // The weekly plan may hold the same dish on two days, so there the day decides.
  if (planDay) await takeOffDay(db, accountId, planDay);
  else {
    for (const r of await basketRecipes(db, basket)) if (!r.day && dishKey(r.name) === dishKey(dish.recipe.name)) await takeOff(db, accountId, r.id, list);
    await saveRecipe(db, accountId, dish.recipe);
  }
  const parts: Part[] = [];
  for (const i of dish.recipe.ingredients) {
    if (dish.have.includes(i.key)) continue;
    const need = toBuy(i, factorOf(dish));
    parts.push({ key: i.key, ...need });
    const old = (await db.query("select quantity::float8 quantity, unit, checked_at from basket_items where basket_id = $1 and item_key = $2", [basket, i.key])).rows[0];
    if (!old) {
      await db.query(
        `insert into basket_items (basket_id, item_key, raw_text, name, department, quantity, unit, optional, asked) values ($1,$2,$3,$4,$5,$6,$7,$8,false)`,
        [basket, i.key, `${dish.recipe.name}: ${i.name}`, i.name, i.department, need.quantity, need.unit, i.optional]);
    } else {
      // What is already in the cart was for something else, so only the new amount is missing.
      const sum = old.checked_at ? need : addNeed({ name: i.name, quantity: old.quantity, unit: old.unit }, need);
      await db.query(`update basket_items set quantity = $3, unit = $4, checked_at = null, optional = optional and $5${old.checked_at ? AGAIN : ""} where basket_id = $1 and item_key = $2`,
        [basket, i.key, sum.quantity, sum.unit, i.optional]);
    }
  }
  await db.query("insert into basket_recipes (basket_id, name, servings, parts, plan_day) values ($1,$2,$3,$4,$5)", [basket, dish.recipe.name, dish.servings, JSON.stringify(parts), planDay]);
  return parts.length;
}

interface InBasket { id: string; name: string; servings: number; parts: Part[]; day: string | null }
const basketRecipes = async (db: pg.PoolClient, basketId: string): Promise<InBasket[]> =>
  (await db.query("select id, name, servings, parts, to_char(plan_day, 'YYYY-MM-DD') as day from basket_recipes where basket_id = $1 order by id", [basketId])).rows;

/** Takes one recipe off the list, and only its share of each item. */
export async function takeOff(db: pg.PoolClient, accountId: string, id: string, list?: { id: string }): Promise<string | undefined> {
  const basket = await activeBasketId(db, accountId, list);
  const all = await basketRecipes(db, basket);
  const recipe = all.find((r) => r.id === id);
  if (!recipe) return undefined;
  const others = new Set(all.filter((r) => r !== recipe).flatMap((r) => r.parts.map((p) => p.key)));
  for (const p of recipe.parts) {
    const old = (await db.query("select quantity::float8 quantity, unit, asked, checked_at from basket_items where basket_id = $1 and item_key = $2", [basket, p.key])).rows[0];
    if (!old || old.checked_at) continue; // already in the cart
    const where = "where basket_id = $1 and item_key = $2";
    if (!old.asked && !others.has(p.key)) { await db.query(`delete from basket_items ${where}`, [basket, p.key]); continue; }
    const left = combine({ name: p.name, quantity: old.quantity, unit: old.unit }, p, -1);
    if (!left) continue;
    if (left.quantity > 0.02) await db.query(`update basket_items set quantity = $3, unit = $4 ${where}`, [basket, p.key, left.quantity, left.unit]);
    else await db.query(`update basket_items set quantity = 1, unit = 'unit' ${where}`, [basket, p.key]); // someone still asked for it
  }
  await db.query("delete from basket_recipes where id = $1", [id]);
  // The dinner stays in the plan, but its ingredients are no longer on the list.
  if (recipe.day) await db.query("update meal_plans set listed = false where account_id = $1 and day = $2", [accountId, recipe.day]);
  return recipe.name;
}

export async function takeOffDay(db: pg.PoolClient, accountId: string, day: string): Promise<void> {
  const found = (await basketRecipes(db, await activeBasketId(db, accountId))).find((r) => r.day === day);
  if (found) await takeOff(db, accountId, found.id);
}

export async function takeOffByName(db: pg.PoolClient, accountId: string, name: string, list?: { id: string }): Promise<string | undefined> {
  const keys = [name, name.replace(/^ה(?=\S{3})/, "")].map(dishKey);
  const found = (await basketRecipes(db, await activeBasketId(db, accountId, list))).filter((r) => keys.includes(dishKey(r.name)));
  for (const r of found) await takeOff(db, accountId, r.id, list);
  return found[0]?.name;
}

/** What the shopping for these dishes costs. */
export async function dishCost(db: pg.PoolClient, accountId: string, dishes: Dish[]): Promise<Total | undefined> {
  const match = await matcher(db, accountId);
  const { placeOf } = await places(db, accountId);
  return match && basketTotal(shoppingFor(dishes).map((n) => {
    const supplier = placeOf(n.key, n.department);
    return { ...n, ...(supplier ? { supplier } : match(n.key, n.name)) };
  }));
}

// ---------- The conversation in WhatsApp ----------

/** The one open question. For a week, the dishes are kept in the plan itself. Questions about lists keep an id there instead. */
export interface Draft {
  code: string; dishes: Dish[]; kind: "recipe" | "week" | "join" | "leave" | "delete" | "finish" | "remove" | "limit";
  /** The shared list it is about. Missing for the private one. */
  list?: { id: string; name: string };
}

/** A question about a list they are no longer on doesn't count. */
export async function readDraft(db: pg.PoolClient, accountId: string): Promise<Draft | undefined> {
  const d = (await db.query(
    `select d.code, d.dishes, d.kind, d.list_id, l.name from recipe_drafts d
     left join lists l on l.id = d.list_id and exists (select 1 from list_members m join users u on u.id = m.user_id where m.list_id = l.id and u.account_id = d.account_id)
     where d.account_id = $1 and d.created_at > now() - interval '1 day'`, [accountId])).rows[0];
  if (!d || (d.list_id && !d.name)) return undefined;
  return { code: d.code, dishes: d.dishes, kind: d.kind, ...(d.list_id && { list: { id: d.list_id, name: d.name } }) };
}
export async function writeDraft<T = Dish[]>(db: pg.PoolClient, accountId: string, dishes: T, kind: Draft["kind"] = "recipe", list?: Draft["list"]): Promise<Omit<Draft, "dishes"> & { dishes: T }> {
  const code = randomBytes(6).toString("hex");
  await db.query(
    `insert into recipe_drafts (account_id, code, dishes, kind, list_id) values ($1,$2,$3,$4,$5)
     on conflict (account_id) do update set code = excluded.code, dishes = excluded.dishes, kind = excluded.kind, list_id = excluded.list_id, created_at = now()`,
    [accountId, code, JSON.stringify(dishes), kind, list?.id ?? null]);
  return { code, dishes, kind, ...(list && { list: { id: list.id, name: list.name } }) };
}
export const dropDraft = (db: pg.PoolClient, accountId: string) => db.query("delete from recipe_drafts where account_id = $1", [accountId]);

/** Uses the number they wrote, then the recipe's own, then what this household usually cooks. */
export async function planRequest(db: pg.PoolClient, accountId: string, { dishes, servings }: Pick<RecipeRequest, "dishes" | "servings">): Promise<Dish[]> {
  if (servings) await db.query("update accounts set servings = $2 where id = $1", [accountId, servings]);
  const usual = await usualServings(db, accountId);
  return dishes.map((r) => {
    const people = servings ?? (r.source === "own" ? r.servings : usual ?? r.servings);
    return planDish(r, r.servings >= WHOLE && people < r.servings ? r.servings : people);
  });
}

/** Changes how many people a draft is for, and keeps what they said they have. */
export const rescale = (dishes: Dish[], servings: number): Dish[] =>
  dishes.map((d) => ({ ...d, servings, have: [...new Set([...d.have.filter((k) => !planDish(d.recipe, d.servings).have.includes(k)), ...planDish(d.recipe, servings).have])] }));

// ---------- For the page ----------

export async function recipesPage(db: pg.PoolClient, accountId: string) {
  const own = await savedRecipes(db, accountId);
  const inBasket = (await basketRecipes(db, await activeBasketId(db, accountId))).map(({ id, name, servings }) => ({ id, name, servings }));
  return { own, inBasket, servings: await usualServings(db, accountId) };
}
export type RecipesState = Awaited<ReturnType<typeof recipesPage>>;

/** Runs one change at a time per account, all or nothing. */
export async function withAccount<T>(accountId: string, work: (db: pg.PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query("begin");
    await db.query("select 1 from accounts where id = $1 for update", [accountId]);
    const result = await work(db);
    await db.query("commit");
    return result;
  } catch (e) {
    await db.query("rollback");
    throw e;
  } finally {
    db.release();
  }
}
