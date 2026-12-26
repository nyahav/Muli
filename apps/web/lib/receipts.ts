import { createHash } from "node:crypto";
import type pg from "pg";

// Reads receipts from the link a chain sends. The page behind it is drawn from JSON, and that is what we read.
// Only addresses built here are opened, never one a message or a redirect chose.

// Two receipts companies: Weezmo (יוחננוף) and Pairzon (טיב טעם).
const SHORT = "https://wee.ai", RECEIPTS = "https://receipts.weezmo.com", PAIRZON = "https://public.pairzon.com";
const base = (real: string) => process.env.MULI_RECEIPTS_BASE ?? real; // the tests put a stand-in here
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Who the shop is, by its number at the receipts company. Many kinds of shops use it, and only groceries belong here. */
const SHOPS: Record<string, string> = {
  "048924d9-4eb1-47eb-8210-07e614beca6f": "7290803800003", // יוחננוף
  "6d331b2b-3993-4461-ad76-edd9fcf9b304": "7290873255550", // טיב טעם
};
export const READS = "יוחננוף ושל טיב טעם"; // after "קבלות של"
const MAX_BYTES = 1_000_000, MAX_ITEMS = 500, TIMEOUT_MS = 8_000;
export const MAX_RECEIPTS = 12;

export interface Line { code: string; name: string; quantity: number; paid: number; weighed?: boolean }
export interface Receipt { hash: string; chain: string; store: string; /** Israel time, without a zone. */ at: string; total: number; items: Line[] }
/** later: try again. gone: no such receipt. shop: not one we know. kind: a refund, or nothing on it. */
export type Trouble = "later" | "gone" | "shop" | "kind";

/** The receipts a message links to. "other" is a receipt from a company we can't read. Undefined when it isn't about one. */
export function receiptLinks(text: string): { ids: string[]; other: boolean } | undefined {
  const ids = [...text.matchAll(/https?:\/\/(?:www\.)?wee\.ai\/r\/(\w{6,64})|https?:\/\/receipts\.weezmo\.com\/\S*?[?&]q=([0-9a-f-]{36})/gi)].map((m) => m[1] ?? m[2]!.toLowerCase());
  // At Pairzon a receipt is found by the shop's number there too, so those are "1289/<code>".
  for (const [, shop, code] of text.matchAll(/https?:\/\/public\.pairzon\.com\/(\d{1,8})\/([\w-]{6,64})/gi)) ids.push(`${shop}/${code}`);
  for (const [link] of text.matchAll(/https?:\/\/public\.pairzon\.com\/[\w-]+\.html\?\S+/gi)) { const id = pairzonId(link); if (id) ids.push(id); }
  if (ids.length) return { ids: [...new Set(ids)], other: false };
  return /https?:\/\/\S/.test(text) && /קבלה|קבלות|חשבונית/.test(text) ? { ids: [], other: true } : undefined;
}

/** "1289/<uuid>", from the address of a receipt's page. */
function pairzonId(address: string): string | undefined {
  const url = new URL(address, PAIRZON), id = url.searchParams.get("id") ?? "", shop = url.searchParams.get("p") ?? "";
  return url.origin === PAIRZON && UUID.test(id) && /^\d{1,8}$/.test(shop) ? `${shop}/${id.toLowerCase()}` : undefined;
}

async function fetchPairzon(id: string, signal: AbortSignal): Promise<Receipt | Trouble> {
  let [shop, code] = id.split("/") as [string, string];
  if (!UUID.test(code)) {
    const r = await fetch(`${base(PAIRZON)}/${shop}/${code}`, { redirect: "manual", signal });
    await r.body?.cancel();
    const to = r.headers.get("location"), found = to ? pairzonId(to) : undefined;
    if (!found) return r.status > 500 || r.status === 429 ? "later" : "gone";
    [shop, code] = found.split("/") as [string, string];
  }
  const r = await fetch(`${base(PAIRZON)}/v1.0/documents/${code}?p=${shop}`, { redirect: "error", signal });
  // They answer 500 to a receipt that doesn't exist.
  if (!r.ok) { await r.body?.cancel(); return r.status > 500 || r.status === 429 ? "later" : "gone"; }
  return readPairzon(JSON.parse(await readText(r)));
}

export async function fetchReceipt(id: string): Promise<Receipt | Trouble> {
  try {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    if (id.includes("/")) return await fetchPairzon(id, signal);
    let uuid: string | null = id;
    if (!UUID.test(id)) {
      const r = await fetch(`${base(SHORT)}/r/${id}`, { redirect: "manual", signal });
      await r.body?.cancel();
      const to = r.headers.get("location");
      if (!to) return r.status >= 500 || r.status === 429 ? "later" : "gone";
      const url = new URL(to, SHORT);
      uuid = url.origin === RECEIPTS ? url.searchParams.get("q") : null;
      if (!uuid || !UUID.test(uuid)) return "gone";
    }
    const r = await fetch(`${base(RECEIPTS)}/api/receipts/${uuid}`, { redirect: "error", signal });
    if (!r.ok) { await r.body?.cancel(); return r.status >= 500 || r.status === 429 ? "later" : "gone"; }
    return readReceipt(JSON.parse(await readText(r)));
  } catch (e) {
    console.error("Receipt not read:", e instanceof Error ? e.name : "unknown"); // no address: it opens the receipt
    return "later";
  }
}

async function readText(r: Response): Promise<string> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of (r.body ?? []) as unknown as AsyncIterable<Uint8Array>) { if ((size += part.length) > MAX_BYTES) throw new Error("too big"); parts.push(part); }
  return Buffer.concat(parts).toString("utf8").replace(/^\uFEFF/, "");
}

const money = (n: unknown) => Math.round(Number(n) * 100) / 100;

/** Takes only what we keep. The rest of it has the person's name, club number and card. */
export function readReceipt(json: any): Receipt | Trouble {
  const r = Array.isArray(json) ? json[0] : json;
  if (typeof r?.id !== "string" || !r.businessID || /^[0-]+$/.test(r.businessID)) return "gone"; // a made-up address gets an empty receipt
  const chain = SHOPS[String(r.businessID).toLowerCase()];
  if (!chain) return "shop";
  // They write the shop's own clock and call it UTC.
  const at = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)/.exec(String(r.createdDate)), total = money(r.total);
  if (r.receiptType !== "Purchase" || !at || !(total > 0) || !Array.isArray(r.items)) return "kind";
  const items = readLines(r.items, "itemCode", "additionalData");
  if (!items.length) return "kind";
  return { hash: hashOf(r.id), chain, store: String(r.tBranch?.internalID ?? ""), at: `${at[1]} ${at[2]}`, total, items };
}

/** The same from Pairzon, which names things differently. */
export function readPairzon(r: any): Receipt | Trouble {
  if (typeof r?.id !== "string" || !r.businessID) return "gone";
  const chain = SHOPS[String(r.businessID).toLowerCase()];
  if (!chain) return "shop";
  const at = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)/.exec(String(r.createdDate)), total = money(r.total);
  if (r.documentType !== "receipt" || !at || !(total > 0) || !Array.isArray(r.items)) return "kind";
  const items = readLines(r.items, "code", "additionalInfo");
  if (!items.length) return "kind";
  return { hash: hashOf(r.id), chain, store: String(r.storeInternalID ?? ""), at: `${at[1]} ${at[2]}`, total, items };
}

const hashOf = (id: string) => createHash("sha256").update(`receipt:${id.toLowerCase()}`).digest("hex");
const SIGNS: Record<string, string> = { "&quot;": '"', "&#34;": '"', "&#39;": "'", "&apos;": "'", "&amp;": "&", "&nbsp;": " " };

function readLines(list: any[], codeAt: string, extrasAt: string): Line[] {
  const items: Line[] = [];
  for (const i of list.slice(0, MAX_ITEMS)) {
    const quantity = Number(i?.quantity), code = String(i?.[codeAt] ?? "").trim().slice(0, 30);
    const name = String(i?.name ?? "").replace(/&(?:quot|apos|amp|nbsp|#34|#39);/g, (sign) => SIGNS[sign]!).trim().slice(0, 100);
    if (!name || !(quantity > 0) || !(quantity < 1000) || !(Number(i.total) >= 0)) continue; // something returned, or a line of text
    // A line's discounts are listed under it, as in "פסטה 3ב18: -2.90".
    const off = (Array.isArray(i[extrasAt]) ? i[extrasAt] : []).map((d: any) => Number(d?.value)).filter((n: number) => n < 0).reduce((a: number, b: number) => a + b, 0);
    items.push({ code, name, quantity, paid: Math.max(0, money(Number(i.total) + off)), ...(i.is_weight === true && { weighed: true }) });
  }
  return items;
}

/** False when they sent it before. */
export async function saveReceipt(db: pg.PoolClient, accountId: string, r: Receipt): Promise<boolean> {
  const { rows } = await db.query(
    `insert into receipts (account_id, source_hash, chain_id, branch_id, bought_at, total)
     values ($1, $2, $3, (select id from branches where id = $3 || '-' || $4), $5, $6) on conflict do nothing returning id`, [accountId, r.hash, r.chain, r.store, r.at, r.total]);
  if (!rows[0]) return false;
  await db.query(
    `insert into receipt_items select $1, l.position, l.code, l.name, l.quantity, coalesce(l.weighed, c.is_weighted, l.quantity <> trunc(l.quantity)), l.paid
     from jsonb_to_recordset($2::jsonb) as l(position int, code text, name text, quantity numeric, paid numeric, weighed boolean)
     left join chain_items c on c.chain_id = $3 and c.item_code = l.code`,
    [rows[0].id, JSON.stringify(r.items.map((i, position) => ({ position, ...i }))), r.chain]);
  return true;
}

/** Anyone with the link sees the name, the club number and the card, so it doesn't stay in the messages we keep. */
export async function forgetLinks(db: pg.PoolClient, userId: string): Promise<void> {
  await db.query(`update inbound_messages set body = '[קבלה]' where user_id = $1 and body ~* '(wee\\.ai|receipts\\.weezmo\\.com|public\\.pairzon\\.com)/'`, [userId]);
}
