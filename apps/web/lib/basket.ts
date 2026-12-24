import { type Basket, type BasketItem, type Op, type ParsedItem, type Supplier, type Product, matchProduct, parseNew, productItem, withSupplier } from "@muli/core";
import type pg from "pg";
import { pool } from "./db.ts";
import { HOME_BRANCH, loadShelf } from "./prices.ts";

const MAX_ITEMS = 300;

export async function activeBasketId(db: pg.PoolClient, accountId: string): Promise<string> {
  const find = () => db.query("select id from baskets where account_id = $1 and status <> 'done'", [accountId]);
  const found = (await find()).rows[0];
  if (found) return found.id;
  await db.query("insert into baskets (account_id) values ($1) on conflict (account_id) where status <> 'done' do nothing", [accountId]);
  return (await find()).rows[0].id;
}

export async function readBasket(db: pg.PoolClient, accountId: string): Promise<Basket> {
  const id = await activeBasketId(db, accountId);
  const { rows } = await db.query<BasketItem>(
    `select item_key as key, name, department, quantity::float8 as quantity, unit, optional, checked_at is not null as checked
     from basket_items where basket_id = $1 order by id`, [id]);
  const { rows: recipes } = await db.query<{ id: string; name: string; servings: number; keys: string[] }>(
    `select id, name, servings, array(select p->>'key' from jsonb_array_elements(parts) p) as keys from basket_recipes where basket_id = $1 order by id`, [id]);
  const match = await matcher(db, accountId);
  const { suppliers, placeOf } = await places(db, accountId);
  const items = rows.map((i) => {
    const supplier = placeOf(i.key, i.department);
    const forDishes = recipes.filter((r) => r.keys.includes(i.key)).map((r) => r.name);
    return { ...i, ...(supplier ? { supplier } : match?.(i.key, i.name)), ...(forDishes.length && { recipes: forDishes }) };
  });
  return { id, items, recipes: recipes.map(({ keys: _, ...r }) => r), suppliers };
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
export async function matcher(db: pg.PoolClient, accountId: string): Promise<((key: string, name: string) => ReturnType<typeof matchProduct>) | undefined> {
  const chosen = new Map((await db.query("select item_key, chain_item_id from preferences where account_id = $1", [accountId]))
    .rows.map((r) => [r.item_key as string, r.chain_item_id as string]));
  // The list must work even when prices can't be read.
  const shelf = await loadShelf(HOME_BRANCH).catch((e) => { console.error("Prices unavailable:", e.message); return []; });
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
      await db.query("update basket_items set checked_at = null, asked = true where basket_id = $1 and item_key = $2", [basketId, i.key]);
      if (i.explicit) await db.query("update basket_items set quantity = $3, unit = $4 where basket_id = $1 and item_key = $2", [basketId, i.key, i.quantity, i.unit]);
      else if (!old.checked_at) already.push(i.name);
    }
  }
  return already;
}

/** Puts exactly this product on the list, and remembers it. Returns the name it has there. */
export async function addProduct(db: pg.PoolClient, accountId: string, product: Product, { quantity = 1, department }: { quantity?: number; department?: string } = {}): Promise<string> {
  const { id: basketId, items } = await readBasket(db, accountId);
  const same = items.find((i) => i.product?.id === product.id);
  if (same) {
    // Already on the list under their own word: keep it, and only raise a plain count.
    await db.query("update basket_items set checked_at = null, asked = true, quantity = case when unit = 'unit' then greatest(quantity, $3) else quantity end where basket_id = $1 and item_key = $2",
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
export async function finishBasket(db: pg.PoolClient, accountId: string, basketId: string, carry: boolean): Promise<void> {
  await db.query("update baskets set status = 'done', finished_at = now() where id = $1", [basketId]);
  if (!carry) return;
  const next = await activeBasketId(db, accountId);
  await db.query(
    `update basket_recipes r set basket_id = $2 where basket_id = $1 and exists (
       select 1 from basket_items i, jsonb_array_elements(r.parts) p where i.basket_id = $1 and i.checked_at is null and i.item_key = p->>'key')`, [basketId, next]);
  await db.query("update basket_items set basket_id = $2 where basket_id = $1 and checked_at is null", [basketId, next]);
}

async function apply(db: pg.PoolClient, accountId: string, op: Op): Promise<void> {
  switch (op.type) {
    case "add": await addItems(db, op.basketId, parseNew(op.text)); break;
    case "check":
      await db.query("update basket_items set checked_at = case when $3 then coalesce(checked_at, now()) end where basket_id = $1 and item_key = $2", [op.basketId, op.key, op.checked]);
      break;
    case "quantity": await db.query("update basket_items set quantity = $3 where basket_id = $1 and item_key = $2", [op.basketId, op.key, op.quantity]); break;
    case "remove": await db.query("delete from basket_items where basket_id = $1 and item_key = $2", [op.basketId, op.key]); break;
    case "choose": await choose(db, accountId, op.key, op.product.id); break;
    case "product": {
      const product = (await loadShelf(HOME_BRANCH)).find((p) => p.id === op.product.id); // the page's copy is only for showing
      if (product) await addProduct(db, accountId, product);
      break;
    }
    case "place": await placeAt(db, accountId, op.key, op.supplier); break;
    case "supplier": await setSuppliers(db, accountId, withSupplier((await places(db, accountId)).suppliers, op.supplier, op.on)); break;
    case "finish": await finishBasket(db, accountId, op.basketId, op.carry); break;
  }
}

/** Applies the page's changes in order. Changes to a basket that is closed, or not theirs, are ignored. */
export async function updateBasket(accountId: string, ops: Op[]): Promise<Basket> {
  const db = await pool.connect();
  try {
    await db.query("begin");
    await db.query("select 1 from accounts where id = $1 for update", [accountId]); // one change at a time per account
    for (const op of ops) if (op.basketId === (await activeBasketId(db, accountId))) await apply(db, accountId, op);
    const basket = await readBasket(db, accountId);
    await db.query("commit");
    return basket;
  } catch (e) {
    await db.query("rollback");
    throw e;
  } finally {
    db.release();
  }
}
