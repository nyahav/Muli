import { findDepartment, normalize } from "@muli/core";
import type { Db } from "./db.ts";

export interface PriceHit {
  name: string; price: string; unit: string | null; is_weighted: boolean;
  promo_type: string | null; promo_qty: string | null; promo_price: string | null;
}

/** Products actually sold at the branch lately whose name has every word asked for. */
export async function searchPrices(db: Db, branch: string, query: string): Promise<PriceHit[]> {
  const asked = normalize(query).split(" ").filter(Boolean);
  if (!asked.length) return [];
  const words = asked.map((w) => (w.length > 4 ? w.replace(/(יות|ייה|ים|ות|יה)$/, "") : w));
  // The first word must match as a whole word, or "חלב" finds halva and "ביצים" finds Kinder eggs.
  // Endings are allowed only where we removed one, so עגבניות still finds עגבניה.
  const first = words[0]!.replace(/[^\p{L}\p{N}]/gu, "\\$&");
  const wholeWord = `^${first}${words[0] === asked[0] ? "" : "(יות|ייה|ים|ות|יה)?"}( |$)`;
  const soldByWeight = ["ירקות ופירות", "בשר, עוף ודגים"].includes(findDepartment(query) ?? "");
  const { rows } = await db.query<PriceHit>(
    `select * from (select distinct on (c.name, p.price) c.name, p.price, c.unit, c.is_weighted, promo.reward_type promo_type,
            promo.min_qty promo_qty, promo.discounted_price promo_price,
            translate(c.name, '*"\'\'', '') ~ $3 whole, p.last_sale_at
     from prices p join chain_items c on c.id = p.chain_item_id
     left join lateral (
       select i.reward_type, i.min_qty, i.discounted_price
       from promotion_items i join promotions r using (branch_id, promotion_id)
       where i.branch_id = p.branch_id and i.item_code = c.item_code
         and r.audience like '0 %' and not r.is_coupon
         and (now() at time zone 'Asia/Jerusalem') between r.starts_at and r.ends_at
         and ((i.reward_type = '3' and i.min_qty <= 1 and i.discounted_price < p.price)
           or (i.reward_type = '10' and i.min_qty >= 1 and i.discounted_price < p.price * i.min_qty))
       order by i.discounted_price / greatest(i.min_qty, 1) limit 1) promo on true
     where p.branch_id = $1
       and p.last_sale_at > (now() at time zone 'Asia/Jerusalem') - interval '14 days'
       and (select bool_and(translate(c.name, '"''', '') ilike '%' || w || '%') from unnest($2::text[]) w)
     order by c.name, p.price, p.last_sale_at desc) x
     -- What sold most recently is usually what people really buy.
     order by whole desc, ($4 and is_weighted) desc, last_sale_at desc
     limit 5`,
    [branch, words.map((w) => w.replace(/[\\%_]/g, "\\$&")), wholeWord, soldByWeight],
  );
  return rows;
}

const shekels = (n: string | number) => `${Number(n).toFixed(2).replace(/\.00$/, "")} ₪`;

export function formatPrice(h: PriceHit): string {
  const per = h.is_weighted ? ' לק"ג' : "";
  const base = `• ${h.name}: `;
  if (h.promo_type === "3") return `${base}*${shekels(h.promo_price!)}*${per} במבצע, במקום ${shekels(h.price)}`;
  const deal = h.promo_type === "10" ? ` (מבצע: ${Number(h.promo_qty)} ב-${shekels(h.promo_price!)})` : "";
  return `${base}*${shekels(h.price)}*${per}${deal}`;
}

export async function pricesAsOf(db: Db): Promise<string | null> {
  const { rows } = await db.query<{ t: string | null }>(
    `select to_char(to_timestamp(max(substring(file_name from '(\\d{8}-\\d{6})\\.gz$')), 'YYYYMMDD-HH24MISS'),
            'DD.MM, HH24:MI') t from price_files where file_name like 'Price%'`);
  return rows[0]?.t ?? null;
}
