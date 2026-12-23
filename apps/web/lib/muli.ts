import { type ParsedItem, countItems, formatList, parseMessage } from "@muli/core";
import type pg from "pg";
import { createLink } from "./access.ts";
import { activeBasketId, addItems, finishBasket, readBasket } from "./basket.ts";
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
export interface Reply { text: string; link?: string }

/** Handles everything one person sent together and returns a single reply. */
export async function respond(db: pg.PoolClient, accountId: string, isNew: boolean, messages: Incoming[]): Promise<Reply> {
  const parts: string[] = [];
  let link: string | undefined;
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
        const already = await addItems(db, await activeBasketId(db, accountId), p.items);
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
        await finishBasket(db, accountId, await activeBasketId(db, accountId), false);
        parts.push("הסל סגור. הגלגל שלי כמעט ישר היום. מה חסר לפעם הבאה?");
        break;
      case "help": parts.push(HELP); break;
      case "hello": if (!isNew) parts.push("היי! מה חסר בבית?"); break;
      case "thanks": parts.push("בכיף."); break;
      case "delete_me": parts.push('כל המידע שלך יימחק, ואי אפשר לשחזר אותו. לאישור כתבו "כן, למחוק".'); break;
      case "confirm_delete":
        await db.query("delete from accounts where id = $1", [accountId]);
        return { text: "מחקתי הכול." };
    }
  }

  if (listChanged || showList) {
    const { items } = await readBasket(db, accountId);
    const left = items.filter((i) => !i.checked);
    const bought = items.length - left.length;
    if (left.length) parts.push(`${listChanged ? "סידרתי. " : ""}${countItems(left.length)} ברשימה:\n\n${formatList(left)}`);
    if (bought) parts.push(left.length ? `כבר בעגלה: ${bought}.` : "הכול כבר בעגלה.");
    if (!items.length) parts.push("הרשימה ריקה. מה חסר בבית?");
    link = await createLink(db, accountId);
  }
  if (isNew) {
    parts.unshift(HELLO);
    parts.push(listChanged ? 'כתבו "תפריט" כדי לראות מה עוד אני יודע.' : "כתבו לי 3 דברים שחסרים בבית.");
  }
  return { text: [...new Set(parts)].join("\n\n") || 'לא הבנתי. כתבו לי מה חסר, או "תפריט".', link };
}

async function removeItems(db: pg.PoolClient, accountId: string, items: ParsedItem[]) {
  const basket = await activeBasketId(db, accountId);
  const removed: string[] = [], missing: string[] = [];
  for (const i of items) {
    const r = await db.query("delete from basket_items where basket_id = $1 and item_key = $2", [basket, i.key]);
    (r.rowCount ? removed : missing).push(i.name);
  }
  return { removed, missing };
}

async function priceReply(db: pg.PoolClient, query: string): Promise<string> {
  const hits = await searchPrices(db, HOME_BRANCH, query);
  if (!hits.length) return `לא מצאתי "${query}" ביוחננוף אור יהודה.`;
  return `*${query}, יוחננוף אור יהודה:*\n${hits.map(formatPrice).join("\n")}\nמחירים מ-${await pricesAsOf(db)}. המחיר הקובע הוא בקופה.`;
}
