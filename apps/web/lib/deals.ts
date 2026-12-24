import { DEPARTMENTS, type Deal, OTHER, type Product, aisleOf, normalize, tidyDealName } from "@muli/core";
import type pg from "pg";
import { addProduct } from "./basket.ts";
import { type Db, pool } from "./db.ts";
import { loadShelf, pricesAsOf } from "./prices.ts";
import { shopOf } from "./shops.ts";

const FRESH_MS = 10 * 60_000;
const PER_DEPARTMENT = 4;
const PAGE = 60;
const FOOD = DEPARTMENTS.filter((d) => ![OTHER, "ניקיון ובית", "טיפוח ותינוקות", "חיות"].includes(d));
const MAX_KEPT = 12;
const kept = new Map<string, { at: number; deals: Promise<Deal[]> }>(); // by branch

/** Today's promotions, one card for each, biggest discount first. Only a cache: any server can build it again. */
export function loadDeals(branch: string): Promise<Deal[]> {
  const old = kept.get(branch);
  if (old && Date.now() - old.at < FRESH_MS) return old.deals;
  const deals = readDeals(branch);
  kept.delete(branch);
  kept.set(branch, { at: Date.now(), deals });
  for (const b of [...kept.keys()].slice(0, -MAX_KEPT)) kept.delete(b);
  deals.catch(() => { if (kept.get(branch)?.deals === deals) kept.delete(branch); });
  return deals;
}

async function readDeals(branch: string): Promise<Deal[]> {
  const shelf = new Map((await loadShelf(branch)).map((p) => [p.id, p]));
  // Sold in the last week, so it is probably still on the shelf.
  const { rows } = await pool.query(
    `select o.promotion_id, o.chain_item_id, o.description, o.qty::float8 qty, o.total::float8 total, o.redemption_limit,
            to_char(o.ends_at, 'YYYY-MM-DD') ends, o.starts_at > (now() at time zone 'Asia/Jerusalem') - interval '3 days' as is_new
     from offers o join prices p on p.branch_id = o.branch_id and p.chain_item_id = o.chain_item_id
     where o.branch_id = $1 and p.last_sale_at > (now() at time zone 'Asia/Jerusalem') - interval '7 days'
     order by p.last_sale_at desc`, [branch]);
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
export async function someDeals(branch: string, words: string | undefined, count: number): Promise<Deal[]> {
  const deals = await loadDeals(branch);
  if (words) return search(deals, words).slice(0, count);
  return FOOD.map((d) => deals.find((x) => x.department === d)).filter((d) => !!d).sort((a, b) => b.off - a.off).slice(0, count);
}

export async function dealsPage(db: Db, accountId: string, { department, words }: { department?: string; words?: string }) {
  const shop = await shopOf(db, accountId), all = await loadDeals(shop.id);
  const departments = DEPARTMENTS.map((name) => ({ name, count: all.filter((d) => d.department === name).length })).filter((d) => d.count);
  const found = words ? search(all, words) : department ? all.filter((d) => d.department === department) : undefined;
  return {
    shop: shop.name, asOf: await pricesAsOf(db, shop.id), departments, count: found?.length ?? all.length,
    deals: found?.slice(0, PAGE) ?? departments.flatMap(({ name }) => all.filter((d) => d.department === name).slice(0, PER_DEPARTMENT)),
  };
}
export type DealsState = Awaited<ReturnType<typeof dealsPage>>;

/** Puts exactly this product on the list, in the amount the deal needs. Undefined when it isn't on the shelf. */
export async function addDeal(db: pg.PoolClient, accountId: string, productId: string): Promise<string | undefined> {
  const deal = (await loadDeals((await shopOf(db, accountId)).id)).find((d) => d.products.some((p) => p.id === productId));
  const product = deal?.products.find((p) => p.id === productId);
  if (!deal || !product) return undefined;
  const quantity = product.weighted ? Math.max(1, Math.ceil(product.promo!.qty)) : product.promo!.qty;
  return addProduct(db, accountId, product, { quantity, department: deal.department });
}
