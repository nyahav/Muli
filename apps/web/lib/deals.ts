import { DEPARTMENTS, type Deal, OTHER, type Product, aisleOf, normalize, tidyDealName } from "@muli/core";
import type pg from "pg";
import { activeBasketId, choose, placeAt, readBasket } from "./basket.ts";
import { type Db, pool } from "./db.ts";
import { HOME_BRANCH, loadShelf, pricesAsOf } from "./prices.ts";

const FRESH_MS = 10 * 60_000;
const PER_DEPARTMENT = 4;
const PAGE = 60;
const FOOD = DEPARTMENTS.filter((d) => ![OTHER, "ניקיון ובית", "טיפוח ותינוקות", "חיות"].includes(d));
let kept: { at: number; deals: Promise<Deal[]> } | undefined;

/** Today's promotions, one card for each, biggest discount first. Only a cache: any server can build it again. */
export function loadDeals(): Promise<Deal[]> {
  if (kept && Date.now() - kept.at < FRESH_MS) return kept.deals;
  const deals = readDeals();
  kept = { at: Date.now(), deals };
  deals.catch(() => { kept = undefined; });
  return deals;
}

async function readDeals(): Promise<Deal[]> {
  const shelf = new Map((await loadShelf(HOME_BRANCH)).map((p) => [p.id, p]));
  // Sold in the last week, so it is probably still on the shelf.
  const { rows } = await pool.query(
    `select o.promotion_id, o.chain_item_id, o.description, o.qty::float8 qty, o.total::float8 total, o.redemption_limit,
            to_char(o.ends_at, 'YYYY-MM-DD') ends, o.starts_at > (now() at time zone 'Asia/Jerusalem') - interval '3 days' as is_new
     from offers o join prices p on p.branch_id = o.branch_id and p.chain_item_id = o.chain_item_id
     where o.branch_id = $1 and p.last_sale_at > (now() at time zone 'Asia/Jerusalem') - interval '7 days'
     order by p.last_sale_at desc`, [HOME_BRANCH]);
  const deals = new Map<string, Deal>();
  for (const r of rows) {
    const found = shelf.get(r.chain_item_id);
    if (!found) continue;
    const { search: _, sold: __, ...rest } = found;
    const product: Product = { ...rest, promo: { qty: r.qty, total: r.total, ...(r.redemption_limit && { limit: r.redemption_limit }) } };
    const off = 1 - r.total / r.qty / product.price;
    const id = `${r.promotion_id}-${r.qty}-${r.total}`;
    const deal = deals.get(id);
    if (deal) {
      deal.off = Math.min(deal.off, off);
      // The chain cuts names short, so some flavours look the same. One of them is enough.
      if (!deal.products.some((p) => p.name === product.name && p.size?.amount === product.size?.amount && p.price === product.price)) deal.products.push(product);
    }
    else deals.set(id, { id, name: r.description, department: aisleOf(product.name, r.description), off, ends: r.ends, isNew: r.is_new, products: [product] });
  }
  return [...deals.values()].map((d) => ({ ...d, name: tidyDealName(d.name, d.products) })).sort((a, b) => b.off - a.off || a.id.localeCompare(b.id));
}

function search(deals: Deal[], words: string): Deal[] {
  const asked = normalize(words).split(" ").filter(Boolean).map((w) => (w.length > 4 ? w.replace(/(יות|ים|ות)$/, "") : w));
  const text = (d: Deal) => ` ${normalize([d.name, ...d.products.map((p) => p.name)].join(" "))}`;
  return asked.length ? deals.filter((d) => { const t = text(d); return asked.every((w) => t.includes(` ${w}`)); }) : [];
}

/** A few for WhatsApp: the biggest discount in each food department, or whatever was asked about. */
export async function someDeals(words: string | undefined, count: number): Promise<Deal[]> {
  const deals = await loadDeals();
  if (words) return search(deals, words).slice(0, count);
  return FOOD.map((d) => deals.find((x) => x.department === d)).filter((d) => !!d).sort((a, b) => b.off - a.off).slice(0, count);
}

export async function dealsPage(db: Db, { department, words }: { department?: string; words?: string }) {
  const all = await loadDeals();
  const departments = DEPARTMENTS.map((name) => ({ name, count: all.filter((d) => d.department === name).length })).filter((d) => d.count);
  const found = words ? search(all, words) : department ? all.filter((d) => d.department === department) : undefined;
  return {
    asOf: await pricesAsOf(db), departments, count: found?.length ?? all.length,
    deals: found?.slice(0, PAGE) ?? departments.flatMap(({ name }) => all.filter((d) => d.department === name).slice(0, PER_DEPARTMENT)),
  };
}
export type DealsState = Awaited<ReturnType<typeof dealsPage>>;

/** Puts exactly this product on the list, in the amount the deal needs. Undefined when it isn't on the shelf. */
export async function addDeal(db: pg.PoolClient, accountId: string, productId: string): Promise<string | undefined> {
  const deal = (await loadDeals()).find((d) => d.products.some((p) => p.id === productId));
  const product = deal?.products.find((p) => p.id === productId);
  if (!deal || !product) return undefined;
  const quantity = product.weighted ? Math.max(1, Math.ceil(product.promo!.qty)) : product.promo!.qty;
  const basketId = await activeBasketId(db, accountId);
  const { items } = await readBasket(db, accountId);
  const same = items.find((i) => i.product?.id === productId);
  if (same) {
    // Already on the list under their own word: keep it, and only raise a plain count.
    await db.query("update basket_items set checked_at = null, asked = true, quantity = case when unit = 'unit' then greatest(quantity, $3) else quantity end where basket_id = $1 and item_key = $2",
      [basketId, same.key, quantity]);
    return same.name;
  }
  const plain = normalize(product.name);
  const key = items.some((i) => i.key === plain) ? `${plain} ${product.id}` : plain;
  await db.query(
    `insert into basket_items (basket_id, item_key, raw_text, name, department, quantity, unit, asked) values ($1,$2,$3,$3,$4,$5,$6,true) on conflict do nothing`,
    [basketId, key, product.name, deal.department, quantity, product.weighted ? "kg" : "unit"]);
  await choose(db, accountId, key, productId);
  await placeAt(db, accountId, key, null); // the deal is at the supermarket, even if they have a butcher
  return product.name;
}
