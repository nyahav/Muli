import { type ParsedItem, type Product, PRIVATE, basketTotal, countItems, formatList, normalize, options, parseItems, parseMessage, parseNew, plainCommand, priceNow, promoText, readSupplier, readWeek, splitList, withSupplier, withoutGreeting } from "@muli/core";
import type pg from "pg";
import { createLink } from "./access.ts";
import { baseUrl, createCode } from "./agents.ts";
import { activeBasketId, addItems, choose, signUp, finishBasket, places, readBasket, setSuppliers } from "./basket.ts";
import { loadDeals, someDeals } from "./deals.ts";
import { OTHER_RECEIPT, suggestUsuals, takeReceipts, usualButton } from "./history.ts";
import { type ListAnswer, type ListContext, askToFinish, choose as chooseList, listButton, listChat, notFound } from "./lists-chat.ts";
import { type SharedList, deletePerson, myLists } from "./lists.ts";
import { recipeButton, recipeChat } from "./recipe-chat.ts";
import { takeOffByName } from "./recipes.ts";
import { weekButton, weekChat } from "./week-chat.ts";
import { formatPrice, loadShelf, pricesAsOf, shekels } from "./prices.ts";
import { receiptLinks } from "./receipts.ts";
import { type Shop, shopOf } from "./shops.ts";

/** The tappable menu. Choosing a row works exactly like writing its words. */
const MENU: Record<string, { say: string; title: string; description: string }> = {
  list: { say: "הרשימה", title: "הרשימה שלי", description: "מה חסר בבית, מסודר לפי מחלקות" },
  deals: { say: "מבצעים", title: "מבצעי היום", description: "ההנחות הגדולות היום, וקישור לכולן" },
  recipes: { say: "מתכונים", title: "מתכונים", description: "רעיונות לארוחה, והמתכונים שלכם" },
  week: { say: "תוכנית שבועית", title: "התפריט השבועי", description: "ארוחות לכל השבוע, ומה צריך לקנות" },
  total: { say: "כמה יוצא", title: "כמה יוצא הסל?", description: "המחיר בסופר שלכם, לפני שיוצאים" },
  usual: { say: "הקבועים שלי", title: "הקבועים שלי", description: "מה קונים בדרך כלל, לפי הקבלות ששלחתם" },
  lists: { say: "הרשימות שלי", title: "רשימות משותפות", description: "לבית, ליום הולדת, לחג או למשרד" },
  settings: { say: "הגדרות", title: "הגדרות", description: "באיזה סופר קונים, ומראה בהיר או כהה" },
  help: { say: "עזרה", title: "מה עוד אפשר?", description: "כל מה שאפשר לכתוב לי" },
};
const menu: Reply["menu"] = { button: "לתפריט", rows: Object.entries(MENU).map(([id, { title, description }]) => ({ id: `menu:${id}`, title, description })) };

const HELLO = "היי, אני מלי. עגלה עם ראש על הגלגלים 🛒";
const HELP = `*מה אפשר לכתוב לי:*
מה חסר: "חלב 2, ביצים ועגבניות"
מה מבשלים: "שקשוקה ל-4", או להדביק מתכון
"תכנון שבועי", לארוחות של כל השבוע
"מתכונים", לרעיונות ולמתכונים שלכם
"תוריד חלב"
"כמה עולה קוטג"
"מבצעי היום", או "מבצעים על קפה"
"כמה יוצא", למחיר של כל הסל
"הרשימה"
קונים גם במקום אחר? "קונים ירקות בירקן"
"סל חדש"
להעביר לי קבלה של יוחננוף או של טיב טעם, ואלמד מה אתם קונים
"הקבועים שלי", למה שקונים בדרך כלל
"הקבלות שלי", לקניות קודמות
"רשימה חדשה: חג במשרד", לרשימה עם עוד אנשים
"הרשימות שלי"
"הגדרות", לבחירת הסופר
"מחק אותי"`;

export interface Incoming { type: string; body: string | null; /** When it arrived. */ at?: Date }
/** WhatsApp allows one of these in a message: a link button, up to three answer buttons, or a menu. */
export interface Reply { text: string; /** A second message, ready to pass on. */ forward?: string; link?: string; buttons?: { id: string; title: string }[]; menu?: { button: string; rows: { id: string; title: string; description: string }[] } }

/** Handles everything one person sent together and returns a single reply. */
export async function respond(db: pg.PoolClient, ctx: ListContext, isNew: boolean, messages: Incoming[]): Promise<Reply> {
  const { accountId, userId } = ctx.who;
  const parts: string[] = [];
  let link: string | undefined;
  // What to show of each list this message touched. The private one has an empty id.
  const touched = new Map<string, { list?: SharedList; changed?: boolean; show?: boolean; total?: boolean }>();
  const touch = (list: SharedList | undefined, what: { changed?: boolean; show?: boolean; total?: boolean }) => touched.set(list?.id ?? "", { ...touched.get(list?.id ?? ""), list, ...what });
  let asked: ListAnswer | undefined;
  let forward: string | undefined;
  let deals = false, history = false, hello = false, showMenu = false, settings = false;
  const shop = await shopOf(db, accountId);
  /** Handles an answer about a recipe, a week or a list, and returns true when nothing is left to read. */
  const use = async (answer: ListAnswer | undefined, list?: SharedList) => {
    if (!answer) return false;
    if (asked?.text && !asked.buttons && answer.text) parts.push(asked.text); // two answers in one go
    asked = answer;
    forward = answer.forward ?? forward;
    if (answer.added) touch(ctx.lists.find((l) => l.id === answer.list?.id), { show: true });
    if (answer.open !== undefined) touch(answer.open ?? undefined, { show: true });
    if (answer.groceries) await add(parseItems(answer.groceries), list);
    if (answer.rest && answer.open) await add(parseNew(answer.rest), answer.open);
    return true;
  };
  let at: Date | undefined;
  const receipts: string[] = [];
  const add = async (items: ParsedItem[], list?: SharedList) => {
    const basket = await activeBasketId(db, accountId, list);
    if (!list) {
      const already = await addItems(db, basket, items);
      if (already.length) parts.push(`כבר ברשימה: ${already.join(", ")}.`);
      for (const w of await waitingFor(db, ctx.lists, items)) parts.push(`${w.items.join(", ")}: מחכה גם ב״${w.list}״. מביאים לשם? כתבו "${w.list}: ${w.items.join(", ")}".`);
    } else {
      const { already, signed, mine, taken } = await signUp(db, list, basket, items, at);
      if (signed.length) parts.push(`נרשמתם ב״${list.name}״: ${signed.join(", ")}.`);
      if (mine.length) parts.push(`אתם כבר רשומים: ${mine.join(", ")}.`);
      if (taken.length) parts.push(`כבר נתפס ב״${list.name}״: ${taken.join(", ")}.`);
      if (already.length) parts.push(`כבר ברשימה: ${already.join(", ")}.`);
    }
    if (items.length) touch(list, { changed: true });
  };

  for (const sent of messages) {
    const row = sent.type === "button" ? MENU[sent.body?.match(/^menu:(\w+)$/)?.[1] ?? ""] : undefined;
    const m: Incoming = row ? { type: "text", body: row.say } : sent;
    at = sent.at;
    ctx = { ...ctx, lists: await myLists(db, userId) }; // an earlier line may have made or left one
    if (m.type === "button") {
      const id = m.body ?? "";
      if (await use(await listButton(db, ctx, id) ?? await recipeButton(db, accountId, id) ?? await weekButton(db, accountId, id) ?? await usualButton(db, ctx, id))) continue;
      const choice = await answerChoice(db, ctx, id);
      touch(choice?.list, { total: true });
      if (choice) parts.push(`${choice.name}: רשמתי, ואזכור לפעם הבאה.`);
      continue;
    }
    if (m.type !== "text" || !m.body) {
      parts.push("אני קוראת רק טקסט בינתיים. אפשר לכתוב?");
      continue;
    }
    const sentReceipt = receiptLinks(m.body);
    if (sentReceipt) { if (sentReceipt.other) parts.push(OTHER_RECEIPT); receipts.push(...sentReceipt.ids); continue; }
    let body = plainCommand(withoutGreeting(m.body.slice(0, 4000)));
    if (!body) { hello = true; continue; }
    if (await use(await listChat(db, ctx, body))) continue;
    // "למשרד: כוסות". Without a name in front, everything is private.
    let list: SharedList | undefined;
    const named = splitList(body, [PRIVATE, ...ctx.lists.map((l) => l.name)]);
    if (named) {
      if (!named.found.length) { await use(notFound(ctx, named.said)); continue; }
      if (named.found.length > 1) {
        const which = named.found.map((i) => ctx.lists[i - 1]).filter((l): l is SharedList => !!l);
        await use({ ...chooseList("open", which), text: `״${named.said}״ מתאים לכמה רשימות, אז לא הוספתי כלום. כתבו שוב עם השם המלא:\n${which.map((l) => l.name).join("\n")}` });
        continue;
      }
      list = ctx.lists[named.found[0]! - 1];
      body = named.rest;
      if (!body) { touch(list, { show: true }); continue; }
      if (list && await use(await listChat(db, ctx, body, list))) continue;
    } else {
      const only = ctx.lists.filter((l) => normalize(l.name) === normalize(body));
      if (only.length) { touch(only[0], { show: true }); continue; }
    }
    if (list) {
      if (readWeek(body, [], false)) { parts.push(`התפריט השבועי אישי, והמצרכים שלו נכנסים לרשימה הפרטית. ל״${list.name}״ אפשר להוסיף מנה: "${list.name}: שקשוקה ל-4".`); continue; }
    } else {
      const place = await supplierReply(db, accountId, body);
      if (place) { parts.push(place.text); if (place.showList) touch(undefined, { show: true }); continue; }
      if (await use(await weekChat(db, accountId, body))) continue;
    }
    if (await use(await recipeChat(db, accountId, body, list), list)) continue;
    const p = parseMessage(body);
    switch (p.intent) {
      case "add": await add(p.items, list); break;
      case "unclear": // what they write under a list's name is meant for it, such as "על האש: שולחן מתקפל ושישה כיסאות"
        if (list) await add(parseNew(body), list);
        else parts.push('לא בטוחה שהבנתי, אפשר לנסח אחרת?\nאם זה משהו לקנות, כתבו "תוסיף" לפניו.');
        break;
      case "remove": {
        const { removed, missing } = await removeItems(db, accountId, p.items, list);
        if (removed.length) parts.push(`הורדתי: ${removed.join(", ")}.`);
        if (missing.length) parts.push(`לא מצאתי ברשימה: ${missing.join(", ")}.`);
        if (removed.length) touch(list, { show: true });
        break;
      }
      case "price": parts.push(await priceReply(db, shop, p.query)); break;
      case "deals": parts.push(await dealsReply(db, shop, p.query)); deals = true; break;
      case "show": touch(list, { show: true }); break;
      case "total": touch(list, { total: true }); break;
      case "new":
        if (list) { await use(await askToFinish(db, ctx, list)); break; }
        await finishBasket(db, accountId, await activeBasketId(db, accountId), false);
        parts.push("הסל סגור. הגלגל שלי כמעט ישר היום. מה חסר לפעם הבאה?");
        await use(await suggestUsuals(db, accountId, undefined, "אפשר להתחיל מהקבועים:"));
        break;
      case "settings": parts.push(`המחירים אצלכם הם של *${shop.name}*. בהגדרות אפשר לבחור רשת וסניף אחרים, ומראה בהיר או כהה.`); settings = true; break;
      case "usual": await use(await suggestUsuals(db, accountId, list)); break;
      case "receipts": parts.push("כאן הקניות הקודמות שלכם, מה חוזר בהן וכמה הוצאתם."); history = true; break;
      case "agent": {
        const code = await createCode(db, accountId);
        parts.push(`סוכן אישי, כמו Muse או Claude, יכול לקרוא את הרשימות שלכם ולהכין מהן קנייה. אם תרשו, הוא גם יוסיף ויסמן.\n\n*מה הוא יראה:* מה חסר, כמויות, מוצרים ומחירים, גם ברשימות משותפות. בלי מספרי טלפון ובלי שמות של חברים. המידע יגיע גם לחברה שמפעילה את הסוכן.\n\n*קוד החיבור: ${code}*\nהוא תקף 10 דקות, לפעם אחת. אל תמסרו אותו לאף אדם.`);
        link ??= `${baseUrl()}/connect#${code}`;
        break;
      }
      case "help": parts.push(HELP); showMenu = true; break;
      case "hello": hello = true; break;
      case "thanks": parts.push("בכיף."); break;
      case "delete_me": parts.push(`כל המידע שלך יימחק, ואי אפשר לשחזר אותו.${ctx.lists.some((l) => l.size > 1) ? " רשימות משותפות יישארו לשאר החברים, עם מה שהוספת להן." : ""} לאישור כתבו "כן, למחוק".`); break;
      case "confirm_delete":
        await deletePerson(db, ctx.who, ctx.lists);
        return { text: ctx.lists.some((l) => l.size > 1) ? "מחקתי הכול. הרשימות המשותפות נשארו לשאר החברים." : "מחקתי הכול." };
    }
  }

  if (receipts.length) { parts.push(await takeReceipts(db, ctx.who, [...new Set(receipts)])); history = true; }

  const last = asked as ListAnswer | undefined;
  const waiting = last?.buttons; // a question comes before the list
  if (last?.text && !waiting) parts.unshift(last.text);
  const linkTo = async (list?: SharedList) => (await createLink(db, accountId))?.replace("/l#", list ? `/l?list=${list.id}#` : "/l#");
  const now = await myLists(db, userId), many = now.length > 0; // with one list there is nothing to tell apart
  const shown = [...touched.values()].filter(({ list }) => !list || now.some((l) => l.id === list.id)); // a later line may have deleted it
  for (const { list, changed, show } of shown) {
    if (!changed && !show) continue;
    const here = list ? `ב״${list.name}״` : many ? `ב״${PRIVATE}״` : "ברשימה";
    if (waiting) { if (changed) parts.push(`את השאר הוספתי ${list ? `ל״${list.name}״` : "לרשימה"}.`); continue; }
    const { items } = await readBasket(db, accountId, list);
    const left = items.filter((i) => !i.checked);
    const bought = items.length - left.length;
    if (left.length) parts.push(`${changed ? "סידרתי. " : ""}${countItems(left.length)} ${here}:\n\n${formatList(left)}`);
    const free = left.filter((i) => !i.takers).length;
    if (free && free < left.length) parts.push(`עוד לא נרשם אף אחד ל${free === 1 ? "פריט אחד" : `-${free} פריטים`}.`);
    if (bought) parts.push(left.length ? `כבר בעגלה: ${bought}.` : "הכול כבר בעגלה.");
    if (!items.length) parts.push(list ? `״${list.name}״ ריקה. להוספה: "${list.name}: כוסות".` : "הרשימה ריקה. מה חסר בבית?");
    link ??= await linkTo(list);
  }
  let buttons: Reply["buttons"];
  if (waiting) {
    parts.push(last!.text!);
    buttons = waiting;
  } else if (last?.page) link ??= await createLink(db, accountId, last.page);
  if (settings && !waiting) link ??= await createLink(db, accountId, "settings");
  if (history && !waiting) link ??= await createLink(db, accountId, "history");
  if (deals && !waiting) link ??= await createLink(db, accountId, "deals");
  if (!waiting) for (const { list, total } of shown) {
    if (!total) continue;
    const sum = await totalReply(db, accountId, shop, list);
    parts.push(list || many ? `״${list?.name ?? PRIVATE}״\n${sum.text}` : sum.text);
    buttons = sum.buttons ?? buttons;
    link ??= await linkTo(list);
  }
  if (hello && !parts.length) return { text: await welcome(db, accountId, shop, isNew), menu };
  if (isNew) {
    parts.unshift(HELLO);
    parts.push(`המחירים אצלי הם של ${shop.name}. קונים בסופר אחר? כתבו "הגדרות".\nכתבו "תפריט" כדי לראות מה עוד אני יודעת.`);
  } else if (hello) parts.unshift("היי!");
  if (!parts.length) { parts.push("לא הבנתי. כתבו לי מה חסר, או בחרו מהתפריט."); showMenu = true; }
  return { text: [...new Set(parts)].join("\n\n"), link, buttons, forward, ...(!link && !buttons && (last?.menu ? { menu: last.menu } : showMenu && { menu })) };
}

/** What they wrote for themselves, and a shared list also waits for someone to bring. */
async function waitingFor(db: pg.PoolClient, lists: SharedList[], items: ParsedItem[]): Promise<{ list: string; items: string[] }[]> {
  if (!lists.length) return [];
  return (await db.query(
    `select l.name as list, array_agg(i.name order by i.id) as items from basket_items i join baskets b on b.id = i.basket_id and b.status <> 'done' join lists l on l.id = b.list_id
     where l.id = any($1) and i.item_key = any($2) and i.checked_at is null and i.added_by is distinct from muli_user()
     and (select count(*) from list_members where list_id = l.id) > 1 and not exists (select 1 from item_claims where item_id = i.id) group by l.id order by l.id`,
    [lists.map((l) => l.id), items.map((i) => i.key)])).rows;
}

/** The answer to "היי": who Muli is, and what there is to do. */
async function welcome(db: pg.PoolClient, accountId: string, shop: Shop, isNew: boolean): Promise<string> {
  const left = (await readBasket(db, accountId)).items.filter((i) => !i.checked).length;
  const deals = await loadDeals(shop.id).then((d) => d.length, () => 0); // without prices, still say hello
  return [
    isNew ? "*היי, אני מלי!* 🛒\nעגלה עם ראש על הגלגלים. אני דואגת שהבית יהיה מלא ושהקנייה תהיה פשוטה." : `*היי, איזה כיף שחזרתם!* 🛒\n${left ? `ברשימה שלכם: ${countItems(left)}.` : "הרשימה שלכם ריקה כרגע."}`,
    [
      '📝 *רשימת קניות:* כתבו מה חסר, למשל "חלב 2, ביצים ועגבניות", ואני אסדר.',
      '💰 *מחיר הסל:* "כמה יוצא", ותדעו לפני שיוצאים.',
      `🏷️ *מבצעים:* ${deals ? `${deals.toLocaleString("en")} מבצעים היום ב${shop.name}.` : `מה בהנחה היום ב${shop.name}.`}`,
      '🍳 *מתכונים:* "שקשוקה ל-4", והמצרכים ברשימה.',
      "📅 *תפריט שבועי:* מה אוכלים השבוע, ומה לקנות.",
    ].join("\n"),
    "במה נתחיל? אפשר לבחור מהתפריט, או פשוט לכתוב לי מה חסר.",
  ].join("\n\n");
}

async function removeItems(db: pg.PoolClient, accountId: string, items: ParsedItem[], list?: SharedList) {
  const basket = await activeBasketId(db, accountId, list);
  const removed: string[] = [], missing: string[] = [];
  for (const i of items) {
    const r = await db.query("delete from basket_items where basket_id = $1 and item_key = $2", [basket, i.key]);
    const dish = r.rowCount ? undefined : await takeOffByName(db, accountId, i.name, list);
    if (!r.rowCount && !dish && i.name.includes(" ")) {
      // A product from the deals page has the store's long name, so the start of it is enough.
      const { rows } = await db.query("select id, name, item_key from basket_items where basket_id = $1", [basket]);
      const close = rows.filter((x) => normalize(x.name).startsWith(i.name));
      if (close.length === 1) { await db.query("delete from basket_items where id = $1", [close[0].id]); removed.push(close[0].name); continue; }
    }
    (r.rowCount || dish ? removed : missing).push(dish ? `המצרכים ל${dish}` : i.name);
  }
  return { removed, missing };
}

/** "כמה יוצא": the sum, what it leaves out, and one question if a product still has to be chosen. */
async function totalReply(db: pg.PoolClient, accountId: string, shop: Shop, list?: SharedList): Promise<{ text: string; buttons?: Reply["buttons"] }> {
  const { id, items } = await readBasket(db, accountId, list);
  if (items.length && items.every((i) => i.supplier)) return { text: "כל הרשימה נקנית מחוץ לסופר, ושם אין לי מחירים." };
  if (!items.length) return { text: "הרשימה ריקה, אז בינתיים 0 ₪. מה חסר בבית?" };
  const t = basketTotal(items);
  const lines = t.priced
    ? [`*הסל שלך ב${shop.name}: ${t.about ? "בערך " : ""}${shekels(t.total)}*`, t.priced === t.counted ? countItems(t.counted) + "." : `${t.priced} מתוך ${countItems(t.counted)}.`]
    : ["עוד אין לי מחיר לסל."];
  if (t.missing.length) lines.push(`לא מצאתי מחיר: ${t.missing.join(", ")}.`);
  if (t.elsewhere.length) lines.push(`בלי ${t.elsewhere.map((s) => `מה שקונים ב${s}`).join(", ")}.`);
  if (t.about) lines.push("משקל של ירקות, פירות ובשר הוא הערכה.");
  lines.push(`מחירים מ-${await pricesAsOf(db, shop.id)}. המחיר הקובע הוא בקופה.`);

  const open = items.find((i) => i.match === "ask" && !i.optional);
  if (!open) return { text: lines.join("\n") };
  const names = new Set<string>();
  const choices = options(await loadShelf(shop.id), open.name, 12).filter((p) => !names.has(p.name) && names.add(p.name)).slice(0, 3);
  const row = (await db.query("select id from basket_items where basket_id = $1 and item_key = $2", [id, open.key])).rows[0];
  const more = t.ask.length > 1 ? ` (ועוד ${t.ask.length - 1} אחרי זה)` : "";
  lines.push(`\n*${open.name}: איזה מהם?*${more}`, ...choices.map((p: Product) => `${p.name}, ${shekels(priceNow(p))}${p.weighted ? ' לק"ג' : ""}`),
    'יש עוד אפשרויות בדף. כתבו "הרשימה" לקישור.');
  return { text: lines.join("\n"), buttons: choices.map((p) => ({ id: `pick:${row.id}:${p.id}`, title: p.name.slice(0, 20) })) };
}

/** Saves a tapped answer. The item must be on a list this person is on. */
async function answerChoice(db: pg.PoolClient, { who: { accountId }, lists }: ListContext, button: string): Promise<{ name: string; list?: SharedList } | undefined> {
  const [, item, product] = button.match(/^pick:(\d{1,18}):(\d{1,18})$/) ?? [];
  if (!item || !product) return undefined;
  const { rows } = await db.query("select i.item_key, i.name, b.list_id from basket_items i join baskets b on b.id = i.basket_id where i.id = $1 and (b.account_id = $2 or b.list_id = any($3))", [item, accountId, lists.map((l) => l.id)]);
  if (!rows[0]) return undefined;
  await choose(db, accountId, rows[0].item_key, product);
  return { name: rows[0].name, list: lists.find((l) => l.id === rows[0].list_id) };
}

/** "קונים ירקות בירקן", "הכול בסופר", or "רשימה לירקן". Undefined for anything else. */
async function supplierReply(db: pg.PoolClient, accountId: string, body: string): Promise<{ text: string; showList: boolean } | undefined> {
  const { suppliers } = await places(db, accountId);
  const said = readSupplier(body, suppliers);
  if (!said) return undefined;
  if (said.type === "list") {
    const items = (await readBasket(db, accountId)).items.filter((i) => i.supplier === said.name && !i.checked);
    return { showList: false, text: items.length ? formatList(items) : `אין כרגע ברשימה כלום ל${said.name}.` };
  }
  if (said.type === "buy") {
    await setSuppliers(db, accountId, withSupplier(suppliers, said.supplier, true));
    const { name, departments } = said.supplier;
    return { showList: true, text: `רשמתי: ${departments.join(" וגם ")} ב${name}. כתבו "רשימה ל${name}" כדי לקבל רק את החלק הזה, ואפשר להעביר אותו הלאה. לביטול: "הכול בסופר".` };
  }
  const back = said.departments;
  await setSuppliers(db, accountId, back ? suppliers.map((s) => ({ ...s, departments: s.departments.filter((d) => !back.includes(d)) })).filter((s) => s.departments.length) : []);
  return { showList: true, text: back ? `רשמתי: ${back.join(" וגם ")} בסופר.` : "רשמתי: הכול בסופר." };
}

async function dealsReply(db: pg.PoolClient, shop: Shop, query?: string): Promise<string> {
  const deals = await someDeals(shop.id, query, 5);
  if (!deals.length) return query ? `לא מצאתי היום מבצע על ${query}.` : "אין לי כרגע מבצעים להציג.";
  const lines = deals.map((d) => {
    const p = d.products[0]!, kilo = p.weighted ? ' לק"ג' : "";
    return `*${d.name}*\n${p.promo!.qty === 1 ? shekels(p.promo!.total) + kilo : promoText(p)} במקום ${shekels(p.price)}${kilo || (p.promo!.qty === 1 ? "" : " ליחידה")}, ${Math.round(d.off * 100)}% הנחה${p.promo!.qty === 1 && p.promo!.limit ? ` (${promoText(p)})` : ""}`;
  });
  return [`🏷️ *${query ? `מבצעים על ${query}` : "מבצעי היום"}, ${shop.name}*`, ...lines, `לפי המחירים מ-${await pricesAsOf(db, shop.id)}. המחיר הקובע הוא בקופה.`].join("\n\n");
}

async function priceReply(db: pg.PoolClient, shop: Shop, query: string): Promise<string> {
  const hits = options(await loadShelf(shop.id), query, 5);
  if (!hits.length) return `לא מצאתי "${query}" ב${shop.name}.`;
  return `*${query}, ${shop.name}:*\n${hits.map(formatPrice).join("\n")}\nמחירים מ-${await pricesAsOf(db, shop.id)}. המחיר הקובע הוא בקופה.`;
}
