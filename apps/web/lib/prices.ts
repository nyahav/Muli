import { type Listed, type Product, normalize, priceNow } from "@muli/core";
import { type Db, pool } from "./db.ts";

export const HOME_BRANCH = "7290803800003-019"; // יוחננוף אור יהודה גדול
const FRESH_MS = 10 * 60_000;
const shelves = new Map<string, { at: number; shelf: Promise<Listed[]> }>();

/** Everything sold at the branch in the last two weeks. Only a cache: any server can build it again. */
export function loadShelf(branch: string): Promise<Listed[]> {
  const kept = shelves.get(branch);
  if (kept && Date.now() - kept.at < FRESH_MS) return kept.shelf;
  const shelf = readShelf(branch);
  shelves.set(branch, { at: Date.now(), shelf });
  shelf.catch(() => shelves.delete(branch));
  return shelf;
}

const SIZES: Record<string, [number, "g" | "ml" | "m"]> = {
  "גרם": [1, "g"], "קילוגרם": [1000, "g"], "מיליליטר": [1, "ml"], "ליטר": [1000, "ml"], "מטרים": [1, "m"],
};

async function readShelf(branch: string): Promise<Listed[]> {
  const { rows } = await pool.query(
    `select c.id, c.name, p.price::float8 price, c.is_weighted, c.unit, c.quantity::float8 quantity,
            extract(epoch from p.last_sale_at)::float8 * 1000 sold, promo.qty, promo.total
     from prices p join chain_items c on c.id = p.chain_item_id
     left join lateral (
       select case i.reward_type when '3' then 1 else i.min_qty end::float8 qty, i.discounted_price::float8 total
       from promotion_items i join promotions r using (branch_id, promotion_id)
       where i.branch_id = p.branch_id and i.item_code = c.item_code
         and r.audience like '0 %' and not r.is_coupon
         and (now() at time zone 'Asia/Jerusalem') between r.starts_at and r.ends_at
         and ((i.reward_type = '3' and i.min_qty <= 1 and i.discounted_price < p.price)
           or (i.reward_type = '10' and i.min_qty >= 1 and i.min_qty = trunc(i.min_qty) and not c.is_weighted
               and i.discounted_price < p.price * i.min_qty))
       order by i.discounted_price / greatest(i.min_qty, 1) limit 1) promo on true
     where p.branch_id = $1 and p.price > 0
       and p.last_sale_at > (now() at time zone 'Asia/Jerusalem') - interval '14 days'`, [branch]);
  return rows.map((r) => {
    const unit = SIZES[r.unit];
    return {
      id: r.id, name: r.name, price: r.price, weighted: r.is_weighted, search: normalize(r.name), sold: r.sold,
      ...(unit && r.quantity > 0 && !r.is_weighted && { size: { amount: r.quantity * unit[0], of: unit[1] } }),
      ...(r.qty && { promo: { qty: r.qty, total: r.total } }),
    };
  });
}

export const shekels = (n: number) => `${n.toFixed(2).replace(/\.00$/, "")} ₪`;

export function formatPrice(p: Product): string {
  const per = p.weighted ? ' לק"ג' : "";
  const base = `• ${p.name}: *${shekels(priceNow(p))}*${per}`;
  if (p.promo?.qty === 1) return `${base} במבצע, במקום ${shekels(p.price)}`;
  return p.promo ? `${base} (מבצע: ${p.promo.qty} ב-${shekels(p.promo.total)})` : base;
}

export async function pricesAsOf(db: Db): Promise<string | null> {
  const { rows } = await db.query<{ t: string | null }>(
    `select to_char(to_timestamp(max(substring(file_name from '(\\d{8}-\\d{6})\\.gz$')), 'YYYYMMDD-HH24MISS'),
            'DD.MM, HH24:MI') t from price_files where file_name like 'Price%'`);
  return rows[0]?.t ?? null;
}
