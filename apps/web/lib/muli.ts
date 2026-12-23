import { type ListItem, type ParsedItem, countItems, formatList, parseMessage } from "@muli/core";
import type pg from "pg";
import { formatPrice, pricesAsOf, searchPrices } from "./prices.ts";

export const HOME_BRANCH = "7290803800003-019"; // יוחננוף אור יהודה גדול
const HELLO = "היי, אני מולי. עגלה עם ראש על הגלגלים 🛒";
const HELP = `*מה אפשר לכתוב לי:*
• מה חסר: "חלב 2, ביצים ועגבניות"
• "תוריד חלב"
• "כמה עולה קוטג"
• "הרשימה"
• "סל חדש"
• "מחק אותי"`;

export interface Incoming { type: string; body: string | null }

/** Handles everything one person sent together and returns a single reply. */
export async function respond(db: pg.PoolClient, accountId: string, isNew: boolean, messages: Incoming[]): Promise<string> {
  const parts: string[] = [];
  let listChanged = false;
  let showList = false;

  for (const m of messages) {
    if (m.type !== "text" || !m.body) {
      parts.push("אני קורא רק טקסט בינתיים. אפשר לכתוב?");
      continue;
    }
    const p = parseMessage(m.body.slice(0, 4000));
    switch (p.intent) {
      case "add": {
        const already = await addItems(db, accountId, p.items.slice(0, 100));
        if (already.length) parts.push(`כבר ברשימה: ${already.join(", ")}.`);
        if (p.items.length) listChanged = true;
        break;
      }
      case "remove": {
        const { removed, missing } = await removeItems(db, accountId, p.items);
        if (removed.length) parts.push(`הורדתי: ${removed.join(", ")}.`);
        if (missing.length) parts.push(`לא מצאתי ברשימה: ${missing.join(", ")}.`);
        showList ||= removed.length > 0;
        break;
      }
      case "price": parts.push(await priceReply(db, p.query)); break;
      case "show": showList = true; break;
      case "new":
        await db.query("update baskets set status = 'done', finished_at = now() where account_id = $1 and status <> 'done'", [accountId]);
        parts.push("הסל סגור. הגלגל שלי כמעט ישר היום. מה חסר לפעם הבאה?");
        break;
      case "help": parts.push(HELP); break;
      case "hello": if (!isNew) parts.push("היי! מה חסר בבית?"); break;
      case "thanks": parts.push("בכיף."); break;
      case "delete_me": parts.push('כל המידע שלך יימחק, ואי אפשר לשחזר אותו. לאישור כתבו "כן, למחוק".'); break;
      case "confirm_delete":
        await db.query("delete from accounts where id = $1", [accountId]);
        return "מחקתי הכול.";
    }
  }

  if (listChanged || showList) {
    const items = await listItems(db, accountId);
    parts.push(items.length ? `${listChanged ? "סידרתי. " : ""}${countItems(items.length)} ברשימה:\n\n${formatList(items)}` : "הרשימה ריקה. מה חסר בבית?");
  }
  if (isNew) {
    parts.unshift(HELLO);
    parts.push(listChanged ? 'כתבו "תפריט" כדי לראות מה עוד אני יודע.' : "כתבו לי 3 דברים שחסרים בבית.");
  }
  return [...new Set(parts)].join("\n\n") || "לא הבנתי. כתבו לי מה חסר, או \"תפריט\".";
}

async function basketId(db: pg.PoolClient, accountId: string): Promise<string> {
  const found = await db.query("select id from baskets where account_id = $1 and status <> 'done'", [accountId]);
  if (found.rows[0]) return found.rows[0].id;
  return (await db.query("insert into baskets (account_id) values ($1) returning id", [accountId])).rows[0].id;
}

/** Returns names that were already there and did not change. */
async function addItems(db: pg.PoolClient, accountId: string, items: ParsedItem[]): Promise<string[]> {
  if (!items.length) return [];
  const basket = await basketId(db, accountId);
  const already: string[] = [];
  for (const i of items) {
    const added = await db.query(
      `insert into basket_items (basket_id, item_key, raw_text, name, department, quantity, unit, optional)
       values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (basket_id, item_key) do nothing`,
      [basket, i.key, i.raw, i.name, i.department, i.quantity, i.unit, i.optional]);
    if (added.rowCount) continue;
    if (i.explicit) await db.query("update basket_items set quantity = $3, unit = $4 where basket_id = $1 and item_key = $2", [basket, i.key, i.quantity, i.unit]);
    else already.push(i.name);
  }
  return already;
}

async function removeItems(db: pg.PoolClient, accountId: string, items: ParsedItem[]) {
  const basket = await basketId(db, accountId);
  const removed: string[] = [], missing: string[] = [];
  for (const i of items) {
    const r = await db.query("delete from basket_items where basket_id = $1 and item_key = $2", [basket, i.key]);
    (r.rowCount ? removed : missing).push(i.name);
  }
  return { removed, missing };
}

async function listItems(db: pg.PoolClient, accountId: string): Promise<ListItem[]> {
  return (await db.query<ListItem>(
    `select i.name, i.department, i.quantity, i.unit, i.optional from basket_items i
     join baskets b on b.id = i.basket_id where b.account_id = $1 and b.status <> 'done' order by i.id`, [accountId])).rows;
}

async function priceReply(db: pg.PoolClient, query: string): Promise<string> {
  const hits = await searchPrices(db, HOME_BRANCH, query);
  if (!hits.length) return `לא מצאתי "${query}" ביוחננוף אור יהודה.`;
  return `*${query}, יוחננוף אור יהודה:*\n${hits.map(formatPrice).join("\n")}\nמחירים מ-${await pricesAsOf(db)}. המחיר הקובע הוא בקופה.`;
}
