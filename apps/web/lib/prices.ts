import { type Listed, type Product, normalize, priceNow, promoText } from "@muli/core";
import { type Db, pool } from "./db.ts";

export const HOME_BRANCH = "7290803800003-019"; // יוחננוף אור יהודה גדול
const FRESH_MS = 10 * 60_000;
const MAX_SHELVES = 12; // a few megabytes each, on a server with one gigabyte
const shelves = new Map<string, { at: number; shelf: Promise<Listed[]> }>();

/** Everything sold at the branch in the last two weeks. Only a cache: any server can build it again. */
export function loadShelf(branch: string): Promise<Listed[]> {
  const kept = shelves.get(branch);
  const now = kept && Date.now() - kept.at < FRESH_MS ? kept : { at: Date.now(), shelf: readShelf(branch) };
  shelves.delete(branch); // the ones used last stay at the end
  shelves.set(branch, now);
  for (const old of [...shelves.keys()].slice(0, -MAX_SHELVES)) shelves.delete(old);
  if (now !== kept) now.shelf.catch(() => { if (shelves.get(branch) === now) shelves.delete(branch); });
  return now.shelf;
}

const SIZES: Record<string, [number, "g" | "ml" | "m"]> = {
  "גרם": [1, "g"], "קילוגרם": [1000, "g"], "מיליליטר": [1, "ml"], "ליטר": [1000, "ml"], "מטרים": [1, "m"],
};

async function readShelf(branch: string): Promise<Listed[]> {
  const { rows } = await pool.query(
    `select c.id, c.name, p.price::float8 price, c.is_weighted, c.unit, c.quantity::float8 quantity,
            extract(epoch from p.last_sale_at)::float8 * 1000 sold, promo.qty, promo.total, promo.redemption_limit
     from prices p join chain_items c on c.id = p.chain_item_id
     left join (
       select distinct on (chain_item_id) chain_item_id, qty::float8 qty, total::float8 total, redemption_limit
       from offers where branch_id = $1 order by chain_item_id, total / qty) promo on promo.chain_item_id = c.id
     where p.branch_id = $1 and p.price > 0
       and p.last_sale_at > (now() at time zone 'Asia/Jerusalem') - interval '14 days'`, [branch]);
  return rows.map((r) => {
    const unit = SIZES[r.unit];
    return {
      id: r.id, name: r.name, price: r.price, weighted: r.is_weighted, search: normalize(r.name), sold: r.sold,
      ...(unit && r.quantity > 0 && !r.is_weighted && { size: { amount: r.quantity * unit[0], of: unit[1] } }),
      ...(r.qty && { promo: { qty: r.qty, total: r.total, ...(r.redemption_limit && { limit: r.redemption_limit }) } }),
    };
  });
}

export const shekels = (n: number) => `${n.toFixed(2).replace(/\.00$/, "")} ₪`;

export function formatPrice(p: Product): string {
  const per = p.weighted ? ' לק"ג' : "";
  const base = `${p.name}: *${shekels(priceNow(p))}*${per}`;
  if (p.promo?.qty === 1) return `${base} במבצע, במקום ${shekels(p.price)}${p.promo.limit ? ` (${promoText(p)})` : ""}`;
  return p.promo ? `${base} (מבצע: ${promoText(p)})` : base;
}

export async function pricesAsOf(db: Db, branch: string): Promise<string | null> {
  const [chain, store] = branch.split("-");
  const { rows } = await db.query<{ t: string | null }>(
    `select to_char(to_timestamp(max(substring(file_name from '(\\d{8}-\\d{6})\\.gz$')), 'YYYYMMDD-HH24MISS'),
            'DD.MM, HH24:MI') t from price_files where file_name like 'Price%' and file_name ~ ('^Price(Full)?' || $1 || '-[0-9]+-' || $2 || '-')`, [chain, store]);
  return rows[0]?.t ?? null;
}
