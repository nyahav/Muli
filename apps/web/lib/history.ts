import { type Bought, type ParsedItem, type Regular, TRIPS_NEEDED, type Trip, countItems, groceryOf, howOften, israelDate, regularsOf, shortDate, spending, tooSoon } from "@muli/core";
import type pg from "pg";
import { activeBasketId, addItems, addProduct, readBasket } from "./basket.ts";
import type { ListAnswer, ListContext } from "./lists-chat.ts";
import type { SharedList } from "./lists.ts";
import { loadShelf, shekels } from "./prices.ts";
import { MAX_RECEIPTS, READS, type Receipt, type Trouble, fetchReceipt, forgetLinks, saveReceipt } from "./receipts.ts";
import { type Shop, shopOf } from "./shops.ts";

// What was bought before, and what to suggest from it. Nothing joins a list without a yes.

const AT_ONCE = 15;
const HOW = `איך שולחים? כשמגיע לכם SMS עם קישור לקבלה מיוחננוף או מטיב טעם, מעתיקים את ההודעה או מעבירים אותה לכאן. אפשר גם קבלות ישנות, וכמה יחד.`;
/** Codes shorter than a barcode, or that start like this, mean something else at every chain. */
const BARCODE = "length(i.item_code) >= 8 and i.item_code not like '7290000000%'";

/** A year of shopping: receipts, and private lists that were ticked and closed. */
async function readTrips(db: pg.PoolClient, accountId: string, shop: Shop): Promise<Trip[]> {
  const { rows: receipts } = await db.query<{ date: string; items: { name: string; quantity: number; weighted: boolean; code: string | null }[] }>(
    `select to_char(r.bought_at, 'YYYY-MM-DD') as date, jsonb_agg(jsonb_build_object('name', i.name, 'quantity', i.quantity, 'weighted', i.is_weighted,
       'code', case when r.chain_id = $2 or ${BARCODE} then i.item_code end) order by i.position) as items
     from receipts r join receipt_items i on i.receipt_id = r.id where r.account_id = $1 and r.bought_at > now() - interval '1 year' group by r.id`, [accountId, shop.chain]);
  const { rows: ticked } = await db.query<{ date: string; items: { key: string; name: string; department: string }[] }>(
    `select to_char(max(i.checked_at) at time zone 'Asia/Jerusalem', 'YYYY-MM-DD') as date, jsonb_agg(jsonb_build_object('key', i.item_key, 'name', i.name, 'department', i.department)) as items
     from baskets b join basket_items i on i.basket_id = b.id where b.account_id = $1 and b.status = 'done' and i.checked_at > now() - interval '1 year' group by b.id`, [accountId]);
  return [
    ...receipts.map((r) => ({ date: r.date, items: r.items.flatMap((i): Bought[] => {
      const g = groceryOf(i.name);
      return g ? [{ ...g, quantity: i.quantity, unit: i.weighted ? "kg" : "unit", measured: true, ...(i.code && { code: i.code }) }] : [];
    }) })),
    // A list may carry the shop's long name, so it goes through the same words.
    ...ticked.map((t) => ({ date: t.date, items: t.items.flatMap((i): Bought[] => { const g = groceryOf(i.name); return g ? [{ ...g, quantity: 1, unit: "unit", measured: false }] : []; }) })),
  ];
}

export interface Usual extends Regular { onList: boolean; hidden: boolean; /** The exact product at their shop. */ productId?: string }

export async function usuals(db: pg.PoolClient, accountId: string, list?: SharedList): Promise<{ trips: number; regulars: Usual[] }> {
  const shop = await shopOf(db, accountId);
  const { trips, regulars } = regularsOf(await readTrips(db, accountId, shop), israelDate(new Date()).date);
  if (!regulars.length) return { trips, regulars: [] };
  const codes = new Map((await db.query("select item_code, id from chain_items where chain_id = $1 and item_code = any($2)", [shop.chain, regulars.flatMap((r) => r.code ?? [])])).rows.map((r) => [r.item_code as string, r.id as string]));
  const hidden = new Set((await db.query("select item_key from not_usual where account_id = $1", [accountId])).rows.map((r) => r.item_key));
  const waiting = (await readBasket(db, accountId, list)).items.filter((i) => !i.checked);
  return { trips, regulars: regulars.map((r) => {
    const productId = r.code ? codes.get(r.code) : undefined;
    const onList = waiting.some((i) => i.key === r.key || groceryOf(i.name)?.key === r.key || (r.own && !!productId && i.product?.id === productId));
    return { ...r, onList, hidden: hidden.has(r.key), ...(productId && { productId }) };
  }) };
}

const toSuggest = (regulars: Usual[]) => regulars.filter((r) => !r.onList && !r.hidden && !tooSoon(r)).slice(0, AT_ONCE);

/** Puts these on the list in their usual amounts. Without keys, everything Muli would suggest. Returns how many joined. */
export async function addUsuals(db: pg.PoolClient, accountId: string, keys?: string[], list?: SharedList): Promise<number> {
  const { regulars } = await usuals(db, accountId, list);
  const wanted = keys ? regulars.filter((r) => keys.includes(r.key) && !r.onList) : toSuggest(regulars);
  const shelf = wanted.some((r) => r.own) ? await loadShelf((await shopOf(db, accountId)).id).catch(() => []) : [];
  const plain: ParsedItem[] = [];
  for (const r of wanted) {
    const product = r.own ? shelf.find((p) => p.id === r.productId) : undefined;
    if (product) await addProduct(db, accountId, product, { quantity: r.quantity, department: r.department, list });
    else plain.push({ key: r.key, raw: r.name, name: r.name, department: r.department, quantity: r.quantity, unit: r.unit, explicit: true, optional: false });
  }
  await addItems(db, await activeBasketId(db, accountId, list), plain);
  return wanted.length;
}

/** When it is nearly always the same product, that is the one they mean. What they chose themselves stays. */
async function learnProducts(db: pg.PoolClient, accountId: string): Promise<void> {
  for (const r of (await usuals(db, accountId)).regulars) {
    if (!r.own && r.productId) await db.query("insert into preferences (account_id, item_key, chain_item_id) values ($1, $2, $3) on conflict do nothing", [accountId, r.key, r.productId]);
  }
}

// ---------- In chat ----------

const named = (list: Regular[]) => list.map((r) => r.name).join(", ");

/** "הקבועים שלי". With "opening" only when there is something to suggest. */
export async function suggestUsuals(db: pg.PoolClient, accountId: string, list?: SharedList, opening?: string): Promise<ListAnswer | undefined> {
  const { trips, regulars } = await usuals(db, accountId, list);
  const now = toSuggest(regulars);
  if (!now.length) {
    if (opening) return undefined;
    if (trips < TRIPS_NEEDED) return { text: `כדי לדעת מה אתם קונים בדרך כלל, אני צריכה לראות ${TRIPS_NEEDED} קניות. ${trips ? `בינתיים ראיתי ${trips === 1 ? "אחת" : "שתיים"}.` : "עוד לא ראיתי אף אחת."}\n\n${HOW}`, page: "history" };
    return { text: regulars.length ? "אין כרגע מה להוסיף: הקבועים שלכם כבר ברשימה, או שקניתם אותם לא מזמן." : `ראיתי ${trips} קניות, ועוד אין מוצר שחוזר בהן. עוד קבלות יעזרו.`, page: "history" };
  }
  const due = now.filter((r) => r.due), often = now.filter((r) => !r.due);
  return {
    text: [opening ?? `*הקבועים שלכם*, לפי ${trips} קניות`, due.length && `*כנראה נגמר:*\n${named(due)}`, often.length && `*קונים בדרך כלל:*\n${named(often)}`,
      list ? `להוסיף ל״${list.name}״?` : 'להוסיף לרשימה? לבחירה אחד אחד כתבו "הקבלות שלי".'].filter(Boolean).join("\n\n"),
    buttons: [{ id: `usual:add:${list?.id ?? ""}`, title: now.length === 1 ? "להוסיף" : `להוסיף ${now.length} פריטים` }, { id: "usual:no:", title: "לא עכשיו" }],
  };
}

export async function usualButton(db: pg.PoolClient, { who, lists }: ListContext, id: string): Promise<ListAnswer | undefined> {
  const [, action, listId] = id.match(/^usual:(add|no):(\d{0,18})$/) ?? [];
  if (!action) return undefined;
  if (action === "no") return { text: "בסדר, הרשימה לא השתנתה." };
  const list = lists.find((l) => l.id === listId);
  if (listId && !list) return { text: "הרשימה הזו כבר לא אצלכם." };
  const added = await addUsuals(db, who.accountId, undefined, list);
  return added ? { added: true, text: `הוספתי ${countItems(added)} מהקבועים.`, ...(list && { list }) } : { text: "הכול כבר ברשימה." };
}

const TROUBLE: Record<Trouble, string> = {
  later: "לא הצלחתי לפתוח את הקבלה כרגע. נסו לשלוח אותה שוב בעוד כמה דקות.",
  gone: "הקישור הזה לא מוביל לקבלה. אולי הוא נחתך בהעתקה?",
  shop: `אני עוד לא מכירה קבלות מהחנות הזו. בינתיים אני קוראת קבלות של ${READS}.`,
  kind: "זו לא קבלה של קנייה, אז לא שמרתי אותה.",
};
export const OTHER_RECEIPT = `קבלות מהאתר הזה אני עוד לא יודעת לקרוא. בינתיים אני קוראת קבלות של ${READS}.`;

/** Reads and keeps the receipts, and says what is known now. */
export async function takeReceipts(db: pg.PoolClient, { accountId, userId }: { accountId: string; userId: string }, ids: string[]): Promise<string> {
  const read = await Promise.all(ids.slice(0, MAX_RECEIPTS).map(fetchReceipt));
  await forgetLinks(db, userId);
  const saved: Receipt[] = [], old: Receipt[] = [];
  for (const r of read) if (typeof r !== "string") (await saveReceipt(db, accountId, r) ? saved : old).push(r);
  const line = (r: Receipt) => `${shortDate(r.at.slice(0, 10))}.${r.at.slice(0, 4)}: ${countItems(r.items.length)}, ${shekels(r.total)}`;
  const parts: string[] = [];
  if (saved.length) parts.push(`${saved.length === 1 ? "*שמרתי את הקבלה*" : `*שמרתי ${saved.length} קבלות*`} 🧾\n${saved.sort((a, b) => a.at.localeCompare(b.at)).map(line).join("\n")}`);
  if (old.length) parts.push(`${old.length === 1 ? "הקבלה הזו כבר שמורה אצלי" : "אלה כבר שמורות אצלי"}: ${old.map((r) => shortDate(r.at.slice(0, 10))).join(", ")}.`);
  const troubles = read.filter((r) => typeof r === "string");
  for (const t of new Set(troubles)) parts.push(troubles.length > 1 || saved.length || old.length ? `${troubles.filter((x) => x === t).length} לא נשמרו: ${TROUBLE[t]}` : TROUBLE[t]);
  if (ids.length > MAX_RECEIPTS) parts.push(`קראתי את ${MAX_RECEIPTS} הראשונות. שלחו את השאר בהודעה נוספת.`);
  if (saved.length) {
    await learnProducts(db, accountId);
    const { trips, regulars } = await usuals(db, accountId), usual = regulars.filter((r) => !r.hidden);
    if (trips < TRIPS_NEEDED) parts.push(`${trips === TRIPS_NEEDED - 1 ? "עוד קנייה אחת" : `עוד ${TRIPS_NEEDED - trips === 2 ? "שתי" : TRIPS_NEEDED - trips} קניות`}, ואתחיל להציע מה שאתם קונים בדרך כלל. אפשר לשלוח גם קבלות ישנות.`);
    else if (usual.length) parts.push(`לפי ${trips} קניות, אתם קונים בדרך כלל: ${named(usual.slice(0, 8))}${usual.length > 8 ? ` ועוד ${usual.length - 8}` : ""}.\nכתבו "הקבועים שלי", ואציע מה להוסיף לרשימה.`);
    parts.push("שמרתי רק תאריך, סניף, מוצרים ומחירים. בלי שם, כרטיס או מספר מועדון.");
  }
  return parts.join("\n\n");
}

// ---------- On the page ----------

export async function historyPage(db: pg.PoolClient, accountId: string) {
  const { trips, regulars } = await usuals(db, accountId);
  const { rows: receipts } = await db.query<{ id: string; date: string; shop: string; total: number; items: { name: string; quantity: number; weighted: boolean; paid: number }[] }>(
    `select r.id, to_char(r.bought_at, 'YYYY-MM-DD') as date, concat_ws(' ', c.name, b.name) as shop, r.total::float8 as total,
       (select jsonb_agg(jsonb_build_object('name', i.name, 'quantity', i.quantity, 'weighted', i.is_weighted, 'paid', i.paid) order by i.position) from receipt_items i where i.receipt_id = r.id) as items
     from receipts r join chains c on c.id = r.chain_id left join branches b on b.id = r.branch_id where r.account_id = $1 order by r.bought_at desc limit 200`, [accountId]);
  const today = israelDate(new Date()).date;
  return {
    trips, needed: TRIPS_NEEDED, reads: READS, suggested: toSuggest(regulars).map((r) => r.key), receipts, ...spending(receipts, today),
    regulars: regulars.map((r) => ({ key: r.key, name: r.name, due: r.due, onList: r.onList, hidden: r.hidden, quantity: r.quantity, unit: r.unit,
      about: [[r.every && howOften(r.every), `לאחרונה ב-${shortDate(r.last)}`].filter(Boolean).join(", "), `ב-${r.times} מתוך ${trips} קניות`] })),
  };
}
export type HistoryState = Awaited<ReturnType<typeof historyPage>>;

export type HistoryChange = { type: "add"; keys: string[] } | { type: "hide"; key: string; on: boolean } | { type: "delete"; id: string };
export async function changeHistory(db: pg.PoolClient, accountId: string, change: HistoryChange): Promise<void> {
  if (change.type === "add") await addUsuals(db, accountId, change.keys);
  else if (change.type === "delete") await db.query("delete from receipts where id = $1 and account_id = $2", [change.id, accountId]);
  else if (change.on) await db.query("insert into not_usual select $1, $2 where (select count(*) from not_usual where account_id = $1) < 500 on conflict do nothing", [accountId, change.key]);
  else await db.query("delete from not_usual where account_id = $1 and item_key = $2", [accountId, change.key]);
}
