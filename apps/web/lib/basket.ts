import { type Basket, type BasketItem, type Op, PRIVATE, type ParsedItem, type Supplier, type Product, matchProduct, parseNew, productItem, isSignUp, withSupplier } from "@muli/core";
import type pg from "pg";
import { pool } from "./db.ts";
import { type SharedList, lockList, members, myLists, tellManager, tellOthers, userOf } from "./lists.ts";
import { loadShelf } from "./prices.ts";
import { type Shop, shopOf } from "./shops.ts";

const MAX_ITEMS = 300;
/** For something that was already in the cart and is needed again: it counts as added now, by whoever asked. */
export const AGAIN = ", added_by = default, added_at = default";

/** The private basket, unless a shared list is given. The caller has checked that this person is on it. */
export async function activeBasketId(db: pg.PoolClient, accountId: string, list?: { id: string }): Promise<string> {
  const [column, owner] = list ? ["list_id", list.id] : ["account_id", accountId];
  const find = () => db.query(`select id from baskets where ${column} = $1 and status <> 'done'`, [owner]);
  const found = (await find()).rows[0];
  if (found) return found.id;
  await db.query(`insert into baskets (${column}) values ($1) on conflict (${column}) where status <> 'done' do nothing`, [owner]);
  return (await find()).rows[0].id;
}

/** Products and suppliers are always this person's own choices, also on a shared list. */
export async function readBasket(db: pg.PoolClient, accountId: string, list?: SharedList): Promise<Basket> {
  const id = await activeBasketId(db, accountId, list);
  const { rows } = await db.query<BasketItem & { added_by: string | null }>(
    `select item_key as key, name, department, quantity::float8 as quantity, unit, optional, checked_at is not null as checked, added_by
     from basket_items where basket_id = $1 order by id`, [id]);
  const { rows: recipes } = await db.query<{ id: string; name: string; servings: number; keys: string[] }>(
    `select id, name, servings, array(select p->>'key' from jsonb_array_elements(parts) p) as keys from basket_recipes where basket_id = $1 order by id`, [id]);
  const shop = await shopOf(db, accountId), match = await matcher(db, accountId, shop);
  const { suppliers, placeOf } = await places(db, accountId);
  const everyone = list ? await members(db, list.id) : [], me = list && (await userOf(db));
  const people = everyone.map((m) => ({ id: m.id, name: m.name ?? "בלי שם", ...(m.id === me && { me: true }) }));
  const claims = list ? (await db.query<{ key: string; user_id: string }>("select i.item_key as key, c.user_id from item_claims c join basket_items i on i.id = c.item_id where i.basket_id = $1 order by c.claimed_at, c.user_id", [id])).rows : [];
  const items = rows.map(({ added_by, ...i }) => {
    const takers = claims.filter((c) => c.key === i.key).flatMap((c) => people.find((p) => p.id === c.user_id) ?? []);
    const by = everyone.find((m) => m.id === added_by && m.id !== me)?.name;
    const supplier = placeOf(i.key, i.department);
    const forDishes = recipes.filter((r) => r.keys.includes(i.key)).map((r) => r.name);
    return { ...i, ...(supplier ? { supplier } : match?.(i.key, i.name)), ...(forDishes.length && { recipes: forDishes }), ...(by && { by }), ...(takers.length && { takers }) };
  });
  return { id, shop: shop.name, items, recipes: recipes.map(({ keys: _, ...r }) => r), suppliers, ...(list && { list: { id: list.id, name: list.name, mine: list.mine, limit: list.limit, members: people } }) };
}

/** Where this household buys things. "placeOf" is undefined for the supermarket. */
export async function places(db: pg.PoolClient, accountId: string): Promise<{ suppliers: Supplier[]; placeOf: (key: string, department: string) => string | undefined }> {
  const suppliers = (await db.query<Supplier>("select name, departments from suppliers where account_id = $1 order by name", [accountId])).rows;
  if (!suppliers.length) return { suppliers, placeOf: () => undefined };
  const own = new Map((await db.query("select item_key, supplier from supplier_items where account_id = $1", [accountId])).rows.map((r) => [r.item_key as string, (r.supplier ?? undefined) as string | undefined]));
  return { suppliers, placeOf: (key, department) => (own.has(key) ? own.get(key) : suppliers.find((s) => s.departments.includes(department))?.name) };
}

/** Where one item is bought from now on. The supermarket is remembered even before there are suppliers. */
export async function placeAt(db: pg.PoolClient, accountId: string, itemKey: string, supplier: string | null): Promise<void> {
  if (supplier && !(await places(db, accountId)).suppliers.some((s) => s.name === supplier)) return;
  await db.query("insert into supplier_items values ($1,$2,$3) on conflict (account_id, item_key) do update set supplier = excluded.supplier", [accountId, itemKey, supplier]);
}

export async function setSuppliers(db: pg.PoolClient, accountId: string, next: Supplier[]): Promise<void> {
  await db.query("delete from suppliers where account_id = $1 and name <> all($2)", [accountId, next.map((s) => s.name)]);
  for (const s of next) {
    await db.query("insert into suppliers values ($1,$2,$3) on conflict (account_id, name) do update set departments = excluded.departments", [accountId, s.name, s.departments]);
  }
}

/** Finds the product for an item, starting with what this household chose before. Undefined when there are no prices. */
export async function matcher(db: pg.PoolClient, accountId: string, shop?: Shop): Promise<((key: string, name: string) => ReturnType<typeof matchProduct>) | undefined> {
  const { id: branch, chain } = shop ?? await shopOf(db, accountId);
  // A product chosen at one chain is the same barcode at another. Codes that start like this are a chain's own.
  const chosen = new Map((await db.query(
    `select p.item_key, coalesce(same.id, c.id) as id from preferences p join chain_items c on c.id = p.chain_item_id
     left join chain_items same on same.item_code = c.item_code and same.chain_id = $2 and c.is_barcode and length(c.item_code) >= 8 and c.item_code not like '7290000000%'
     where p.account_id = $1`, [accountId, chain]))
    .rows.map((r) => [r.item_key as string, r.id as string]));
  // The list must work even when prices can't be read.
  const shelf = await loadShelf(branch).catch((e) => { console.error("Prices unavailable:", e.message); return []; });
  return shelf.length ? (key, name) => matchProduct(shelf, name, chosen.get(key)) : undefined;
}

/** Remembers which product this household means. Unknown products are ignored. */
export async function choose(db: pg.PoolClient, accountId: string, itemKey: string, productId: string): Promise<void> {
  await db.query(
    `insert into preferences (account_id, item_key, chain_item_id) select $1, $2, id from chain_items where id = $3
     on conflict (account_id, item_key) do update set chain_item_id = excluded.chain_item_id, updated_at = now()`,
    [accountId, itemKey, productId]);
}

/** Returns names that were already waiting on the list and did not change. */
export async function addItems(db: pg.PoolClient, basketId: string, items: ParsedItem[]): Promise<string[]> {
  const already: string[] = [];
  const count = Number((await db.query("select count(*) from basket_items where basket_id = $1", [basketId])).rows[0].count);
  for (const i of items.slice(0, Math.max(0, MAX_ITEMS - count))) {
    const old = (await db.query("select checked_at from basket_items where basket_id = $1 and item_key = $2", [basketId, i.key])).rows[0];
    if (!old) {
      await db.query(
        `insert into basket_items (basket_id, item_key, raw_text, name, department, quantity, unit, optional)
         values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (basket_id, item_key) do nothing`,
        [basketId, i.key, i.raw, i.name, i.department, i.quantity, i.unit, i.optional]);
    } else {
      // Asking again for something already in the cart means it is needed again.
      await db.query(`update basket_items set checked_at = null, asked = true${old.checked_at ? AGAIN : ""} where basket_id = $1 and item_key = $2`, [basketId, i.key]);
      if (i.explicit) await db.query("update basket_items set quantity = $3, unit = $4 where basket_id = $1 and item_key = $2", [basketId, i.key, i.quantity, i.unit]);
      else if (!old.checked_at) already.push(i.name);
    }
  }
  return already;
}

export interface SignUp { already: string[]; signed: string[]; mine: string[]; /** With who has it. */ taken: string[] }
const TOGETHER_MS = 1000;

/** On a shared list, writing something that already waits there means bringing it: "ביצים - יהב". Anything new is simply added. */
export async function signUp(db: pg.PoolClient, list: SharedList, basketId: string, asked: ParsedItem[], at = new Date()): Promise<SignUp> {
  const result: SignUp = { already: [], signed: [], mine: [], taken: [] }, fresh: ParsedItem[] = [];
  for (const i of asked) {
    const old = (await db.query("select checked_at is not null as checked, (select count(*)::int from item_claims where item_id = b.id) as takers from basket_items b where basket_id = $1 and item_key = $2", [basketId, i.key])).rows[0];
    if (!old || !isSignUp(list.mine, old, i)) { fresh.push(i); continue; }
    const who = await claim(db, list, basketId, i.key, at);
    if (who === "signed" || who === "mine") result[who].push(i.name);
    else if (who) result.taken.push(`${i.name} (${who.join(", ")})`);
  }
  result.already = await addItems(db, basketId, fresh);
  return result;
}

/** Signs this person up for one item. Returns who has it when there is no place left. */
export async function claim(db: pg.PoolClient, list: SharedList, basketId: string, key: string, at: Date): Promise<"signed" | "mine" | string[] | undefined> {
  const item = (await db.query("select id, name from basket_items where basket_id = $1 and item_key = $2", [basketId, key])).rows[0];
  if (!item) return undefined;
  const me = await userOf(db);
  const { rows: takers } = await db.query<{ user_id: string; name: string | null; claimed_at: Date }>("select c.user_id, u.name, c.claimed_at from item_claims c join users u on u.id = c.user_id where c.item_id = $1 order by c.claimed_at", [item.id]);
  if (takers.some((t) => t.user_id === me)) return "mine";
  if (list.limit !== null && takers.length >= list.limit) {
    // Two people who wrote it in the same second couldn't know about each other. Both stay, and the manager decides.
    if (!takers.some((t) => Math.abs(at.getTime() - t.claimed_at.getTime()) <= TOGETHER_MS)) return takers.map((t) => t.name ?? "בלי שם");
    await tellManager(db, list.id, `⚠️ כמה אנשים נרשמו יחד ל״${item.name}״ ב״${list.name}״, יותר ממה שהגדרתם. כדאי לסכם מי מביא.`);
  }
  await db.query("insert into item_claims values ($1, $2, $3)", [item.id, me, at]);
  return "signed";
}

/** They no longer bring these. Returns the names that came off. */
export async function unclaim(db: pg.PoolClient, lists: { id: string }[], keys: string[]): Promise<{ name: string; list: string }[]> {
  return (await db.query(
    `delete from item_claims c using basket_items i, baskets b where c.item_id = i.id and b.id = i.basket_id and b.status <> 'done'
     and b.list_id = any($1) and i.item_key = any($2) and c.user_id = muli_user() returning i.name, b.list_id as list`, [lists.map((l) => l.id), keys])).rows;
}

/** Puts exactly this product on the list, and remembers it. Returns the name it has there. */
export async function addProduct(db: pg.PoolClient, accountId: string, product: Product, { quantity = 1, department, list }: { quantity?: number; department?: string; list?: SharedList } = {}): Promise<string> {
  const { id: basketId, items } = await readBasket(db, accountId, list);
  const same = items.find((i) => i.product?.id === product.id);
  if (same) {
    // Already on the list under their own word: keep it, and only raise a plain count.
    await db.query(`update basket_items set checked_at = null, asked = true, quantity = case when unit = 'unit' then greatest(quantity, $3) else quantity end${same.checked ? AGAIN : ""} where basket_id = $1 and item_key = $2`,
      [basketId, same.key, quantity]);
    return same.name;
  }
  if (items.length >= MAX_ITEMS) return product.name;
  const item = productItem(items, product);
  await db.query(
    `insert into basket_items (basket_id, item_key, raw_text, name, department, quantity, unit, asked) values ($1,$2,$3,$3,$4,$5,$6,true) on conflict do nothing`,
    [basketId, item.key, product.name, department ?? item.department, quantity, item.unit]);
  await choose(db, accountId, item.key, product.id);
  await placeAt(db, accountId, item.key, null); // the product is from the supermarket, even if they have a butcher
  return product.name;
}

/** Closes the basket. With carry, whatever was not bought moves to the next one. */
export async function finishBasket(db: pg.PoolClient, accountId: string, basketId: string, carry: boolean, list?: SharedList): Promise<void> {
  await db.query("update baskets set status = 'done', finished_at = now() where id = $1", [basketId]);
  if (list) await tellOthers(db, list.id, `הסל של ״${list.name}״ נסגר, והתחיל סל חדש.`);
  if (!carry) return;
  const next = await activeBasketId(db, accountId, list);
  await db.query(
    `update basket_recipes r set basket_id = $2 where basket_id = $1 and exists (
       select 1 from basket_items i, jsonb_array_elements(r.parts) p where i.basket_id = $1 and i.checked_at is null and i.item_key = p->>'key')`, [basketId, next]);
  await db.query("update basket_items set basket_id = $2 where basket_id = $1 and checked_at is null", [basketId, next]);
}

/** Returns what somebody else already brings. */
async function apply(db: pg.PoolClient, accountId: string, op: Op, at: Date, list?: SharedList): Promise<string[] | undefined> {
  switch (op.type) {
    case "add":
      if (list) return (await signUp(db, list, op.basketId, parseNew(op.text), at)).taken;
      await addItems(db, op.basketId, parseNew(op.text));
      break;
    case "claim": {
      if (!list) break;
      if (!op.on) { await unclaim(db, [list], [op.key]); break; }
      const who = await claim(db, list, op.basketId, op.key, at);
      if (Array.isArray(who)) return [`${op.key} (${who.join(", ")})`];
      break;
    }
    case "check":
      await db.query("update basket_items set checked_at = case when $3 then coalesce(checked_at, now()) end where basket_id = $1 and item_key = $2", [op.basketId, op.key, op.checked]);
      break;
    case "quantity": await db.query("update basket_items set quantity = $3 where basket_id = $1 and item_key = $2", [op.basketId, op.key, op.quantity]); break;
    case "remove": await db.query("delete from basket_items where basket_id = $1 and item_key = $2", [op.basketId, op.key]); break;
    case "choose": await choose(db, accountId, op.key, op.product.id); break;
    case "product": {
      const product = (await loadShelf((await shopOf(db, accountId)).id)).find((p) => p.id === op.product.id); // the page's copy is only for showing
      if (product) await addProduct(db, accountId, product, { list });
      break;
    }
    case "place": await placeAt(db, accountId, op.key, op.supplier); break;
    case "supplier": await setSuppliers(db, accountId, withSupplier((await places(db, accountId)).suppliers, op.supplier, op.on)); break;
    case "finish": if (!list || list.mine) await finishBasket(db, accountId, op.basketId, op.carry, list); break; // only its manager closes a shared basket
  }
}

/** Applies the page's changes in order. Changes to a basket that is closed, or not theirs, are ignored, except for things added to a shared list. Undefined when they are not on this shared list, or not any more. */
export async function updateBasket(accountId: string, ops: Op[], listId?: string): Promise<Basket | undefined> {
  const at = new Date(), taken: string[] = []; // before waiting for anyone else on the list
  const db = await pool.connect();
  try {
    await db.query("begin");
    await db.query("select 1 from accounts where id = $1 for update", [accountId]); // one change at a time per account
    const list = listId ? await lockList(db, accountId, listId) : undefined;
    if (listId && !list) { await db.query("rollback"); return undefined; }
    const closing = ops.some((o) => o.type === "finish");
    for (const op of ops) {
      const now = await activeBasketId(db, accountId, list);
      if (op.basketId === now) taken.push(...(await apply(db, accountId, op, at, list)) ?? []);
      // The manager closed the basket while this phone had no reception. What it asked for is still needed.
      else if (list && !closing && (op.type === "add" || op.type === "product")
        && (await db.query("select 1 from baskets where id = $1 and list_id = $2", [op.basketId, list.id])).rowCount) taken.push(...(await apply(db, accountId, { ...op, basketId: now }, at, list)) ?? []);
    }
    const basket: Basket = { ...(await readBasket(db, accountId, list)), ...(taken.length && { taken }) };
    const user = (await db.query("select id from users where account_id = $1", [accountId])).rows[0];
    const shared = user ? await myLists(db, user.id) : [];
    if (shared.length) basket.lists = [{ id: "", name: PRIVATE }, ...shared.map(({ id, name }) => ({ id, name }))];
    await db.query("commit");
    return basket;
  } catch (e) {
    await db.query("rollback");
    throw e;
  } finally {
    db.release();
  }
}
