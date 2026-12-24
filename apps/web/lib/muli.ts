import { type ParsedItem, type Product, basketTotal, countItems, formatList, normalize, options, parseItems, parseMessage, priceNow, promoText, readSupplier, withSupplier, withoutGreeting } from "@muli/core";
import type pg from "pg";
import { createLink } from "./access.ts";
import { activeBasketId, addItems, choose, finishBasket, places, readBasket, setSuppliers } from "./basket.ts";
import { loadDeals, someDeals } from "./deals.ts";
import { type RecipeAnswer, recipeButton, recipeChat } from "./recipe-chat.ts";
import { takeOffByName } from "./recipes.ts";
import { weekButton, weekChat } from "./week-chat.ts";
import { HOME_BRANCH, formatPrice, loadShelf, pricesAsOf, shekels } from "./prices.ts";

/** The tappable menu. Choosing a row works exactly like writing its words. */
const MENU: Record<string, { say: string; title: string; description: string }> = {
  list: { say: "הרשימה", title: "הרשימה שלי", description: "מה חסר בבית, מסודר לפי מחלקות" },
  deals: { say: "מבצעים", title: "מבצעי היום", description: "ההנחות הגדולות היום, וקישור לכולן" },
  recipes: { say: "מתכונים", title: "מתכונים", description: "רעיונות לארוחה, והמתכונים שלכם" },
  week: { say: "תוכנית שבועית", title: "התפריט השבועי", description: "ארוחות לכל השבוע, ומה צריך לקנות" },
  total: { say: "כמה יוצא", title: "כמה יוצא הסל?", description: "המחיר ביוחננוף, לפני שיוצאים" },
  help: { say: "עזרה", title: "מה עוד אפשר?", description: "כל מה שאפשר לכתוב לי" },
};
const menu: Reply["menu"] = { button: "לתפריט", rows: Object.entries(MENU).map(([id, { title, description }]) => ({ id: `menu:${id}`, title, description })) };

const HELLO = "היי, אני מלי. עגלה עם ראש על הגלגלים 🛒";
const HELP = `*מה אפשר לכתוב לי:*
• מה חסר: "חלב 2, ביצים ועגבניות"
• מה מבשלים: "שקשוקה ל-4", או להדביק מתכון
• "תכנון שבועי", לארוחות של כל השבוע
• "מתכונים", לרעיונות ולמתכונים שלכם
• "תוריד חלב"
• "כמה עולה קוטג"
• "מבצעי היום", או "מבצעים על קפה"
• "כמה יוצא", למחיר של כל הסל
• "הרשימה"
• קונים גם במקום אחר? "קונים ירקות בירקן"
• "סל חדש"
• "מחק אותי"`;

export interface Incoming { type: string; body: string | null }
/** WhatsApp allows one of these in a message: a link button, up to three answer buttons, or a menu. */
export interface Reply { text: string; link?: string; buttons?: { id: string; title: string }[]; menu?: { button: string; rows: { id: string; title: string; description: string }[] } }

/** Handles everything one person sent together and returns a single reply. */
export async function respond(db: pg.PoolClient, accountId: string, isNew: boolean, messages: Incoming[]): Promise<Reply> {
  const parts: string[] = [];
  let link: string | undefined;
  let listChanged = false;
  let showList = false;
  let showTotal = false;
  let recipe: RecipeAnswer | undefined;
  let deals = false, hello = false, showMenu = false;
  /** Handles the recipe part of a message, and returns true when nothing is left for the list. */
  const useRecipe = async (answer: RecipeAnswer | undefined) => {
    if (!answer) return false;
    recipe = answer;
    if (answer.added) showList = true;
    if (answer.groceries) await add(parseItems(answer.groceries));
    return true;
  };
  const add = async (items: ParsedItem[]) => {
    const already = await addItems(db, await activeBasketId(db, accountId), items);
    if (already.length) parts.push(`כבר ברשימה: ${already.join(", ")}.`);
    if (items.length) listChanged = true;
  };

  for (const sent of messages) {
    const row = sent.type === "button" ? MENU[sent.body?.match(/^menu:(\w+)$/)?.[1] ?? ""] : undefined;
    const m: Incoming = row ? { type: "text", body: row.say } : sent;
    if (m.type === "button" && await useRecipe(await recipeButton(db, accountId, m.body ?? "") ?? await weekButton(db, accountId, m.body ?? ""))) continue;
    if (m.type === "button") {
      showTotal = true;
      const name = await answerChoice(db, accountId, m.body ?? "");
      if (name) parts.push(`${name}: רשמתי, ואזכור לפעם הבאה.`);
      continue;
    }
    if (m.type !== "text" || !m.body) {
      parts.push("אני קורא רק טקסט בינתיים. אפשר לכתוב?");
      continue;
    }
    const body = withoutGreeting(m.body.slice(0, 4000));
    if (!body) { hello = true; continue; }
    const place = await supplierReply(db, accountId, body);
    if (place) { parts.push(place.text); showList ||= place.showList; continue; }
    if (await useRecipe(await weekChat(db, accountId, body) ?? await recipeChat(db, accountId, body))) continue;
    const p = parseMessage(body);
    switch (p.intent) {
      case "add": await add(p.items); break;
      case "remove": {
        const { removed, missing } = await removeItems(db, accountId, p.items);
        if (removed.length) parts.push(`הורדתי: ${removed.join(", ")}.`);
        if (missing.length) parts.push(`לא מצאתי ברשימה: ${missing.join(", ")}.`);
        showList ||= removed.length > 0;
        break;
      }
      case "price": parts.push(await priceReply(db, p.query)); break;
      case "deals": parts.push(await dealsReply(db, p.query)); deals = true; break;
      case "show": showList = true; break;
      case "total": showTotal = true; break;
      case "new":
        await finishBasket(db, accountId, await activeBasketId(db, accountId), false);
        parts.push("הסל סגור. הגלגל שלי כמעט ישר היום. מה חסר לפעם הבאה?");
        break;
      case "help": parts.push(HELP); showMenu = true; break;
      case "hello": hello = true; break;
      case "thanks": parts.push("בכיף."); break;
      case "delete_me": parts.push('כל המידע שלך יימחק, ואי אפשר לשחזר אותו. לאישור כתבו "כן, למחוק".'); break;
      case "confirm_delete":
        await db.query("delete from accounts where id = $1", [accountId]);
        return { text: "מחקתי הכול." };
    }
  }

  const waiting = (recipe as RecipeAnswer | undefined)?.buttons; // a question about a recipe comes before the list
  if (recipe?.text && !waiting) parts.unshift(recipe.text);
  if (waiting && listChanged) parts.push("את השאר הוספתי לרשימה.");
  else if (listChanged || showList) {
    const { items } = await readBasket(db, accountId);
    const left = items.filter((i) => !i.checked);
    const bought = items.length - left.length;
    if (left.length) parts.push(`${listChanged ? "סידרתי. " : ""}${countItems(left.length)} ברשימה:\n\n${formatList(left)}`);
    if (bought) parts.push(left.length ? `כבר בעגלה: ${bought}.` : "הכול כבר בעגלה.");
    if (!items.length) parts.push("הרשימה ריקה. מה חסר בבית?");
    link = await createLink(db, accountId);
  }
  let buttons: Reply["buttons"];
  if (waiting) {
    parts.push(recipe!.text!);
    buttons = waiting;
  } else if (recipe?.page) link ??= await createLink(db, accountId, recipe.page);
  if (deals && !waiting) link ??= await createLink(db, accountId, "deals");
  if (showTotal && !waiting) {
    const total = await totalReply(db, accountId);
    parts.push(total.text);
    buttons = total.buttons;
    link ??= await createLink(db, accountId);
  }
  if (hello && !parts.length) return { text: await welcome(db, accountId, isNew), menu };
  if (isNew) {
    parts.unshift(HELLO);
    parts.push('כתבו "תפריט" כדי לראות מה עוד אני יודע.');
  } else if (hello) parts.unshift("היי!");
  if (!parts.length) { parts.push("לא הבנתי. כתבו לי מה חסר, או בחרו מהתפריט."); showMenu = true; }
  return { text: [...new Set(parts)].join("\n\n"), link, buttons, ...(showMenu && !link && !buttons && { menu }) };
}

/** The answer to "היי": who Muli is, and what there is to do. */
async function welcome(db: pg.PoolClient, accountId: string, isNew: boolean): Promise<string> {
  const left = (await readBasket(db, accountId)).items.filter((i) => !i.checked).length;
  const deals = await loadDeals().then((d) => d.length, () => 0); // without prices, still say hello
  return [
    isNew ? "*היי, אני מלי!* 🛒\nעגלה עם ראש על הגלגלים. אני דואג שהבית יהיה מלא ושהקנייה תהיה פשוטה." : `*היי, איזה כיף שחזרתם!* 🛒\n${left ? `ברשימה שלכם: ${countItems(left)}.` : "הרשימה שלכם ריקה כרגע."}`,
    [
      '📝 *רשימת קניות:* כתבו מה חסר, למשל "חלב 2, ביצים ועגבניות", ואני אסדר.',
      '💰 *מחיר הסל:* "כמה יוצא", ותדעו לפני שיוצאים.',
      `🏷️ *מבצעים:* ${deals ? `${deals.toLocaleString("en")} מבצעים היום ביוחננוף.` : "מה בהנחה היום ביוחננוף."}`,
      '🍳 *מתכונים:* "שקשוקה ל-4", והמצרכים ברשימה.',
      "📅 *תפריט שבועי:* מה אוכלים השבוע, ומה לקנות.",
    ].join("\n"),
    "במה נתחיל? אפשר לבחור מהתפריט, או פשוט לכתוב לי מה חסר.",
  ].join("\n\n");
}

async function removeItems(db: pg.PoolClient, accountId: string, items: ParsedItem[]) {
  const basket = await activeBasketId(db, accountId);
  const removed: string[] = [], missing: string[] = [];
  for (const i of items) {
    const r = await db.query("delete from basket_items where basket_id = $1 and item_key = $2", [basket, i.key]);
    const dish = r.rowCount ? undefined : await takeOffByName(db, accountId, i.name);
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
async function totalReply(db: pg.PoolClient, accountId: string): Promise<{ text: string; buttons?: Reply["buttons"] }> {
  const { id, items } = await readBasket(db, accountId);
  if (items.length && items.every((i) => i.supplier)) return { text: "כל הרשימה נקנית מחוץ לסופר, ושם אין לי מחירים." };
  if (!items.length) return { text: "הרשימה ריקה, אז בינתיים 0 ₪. מה חסר בבית?" };
  const t = basketTotal(items);
  const lines = t.priced
    ? [`*הסל שלך ביוחננוף אור יהודה: ${t.about ? "בערך " : ""}${shekels(t.total)}*`, t.priced === t.counted ? countItems(t.counted) + "." : `${t.priced} מתוך ${countItems(t.counted)}.`]
    : ["עוד אין לי מחיר לסל."];
  if (t.missing.length) lines.push(`לא מצאתי מחיר: ${t.missing.join(", ")}.`);
  if (t.elsewhere.length) lines.push(`בלי ${t.elsewhere.map((s) => `מה שקונים ב${s}`).join(", ")}.`);
  if (t.about) lines.push("משקל של ירקות, פירות ובשר הוא הערכה.");
  lines.push(`מחירים מ-${await pricesAsOf(db)}. המחיר הקובע הוא בקופה.`);

  const open = items.find((i) => i.match === "ask" && !i.optional);
  if (!open) return { text: lines.join("\n") };
  const names = new Set<string>();
  const choices = options(await loadShelf(HOME_BRANCH), open.name, 12).filter((p) => !names.has(p.name) && names.add(p.name)).slice(0, 3);
  const row = (await db.query("select id from basket_items where basket_id = $1 and item_key = $2", [id, open.key])).rows[0];
  const more = t.ask.length > 1 ? ` (ועוד ${t.ask.length - 1} אחרי זה)` : "";
  lines.push(`\n*${open.name}: איזה מהם?*${more}`, ...choices.map((p: Product) => `• ${p.name}, ${shekels(priceNow(p))}${p.weighted ? ' לק"ג' : ""}`),
    'יש עוד אפשרויות בדף. כתבו "הרשימה" לקישור.');
  return { text: lines.join("\n"), buttons: choices.map((p) => ({ id: `pick:${row.id}:${p.id}`, title: p.name.slice(0, 20) })) };
}

/** Saves a tapped answer. The item must be on one of this household's own lists. */
async function answerChoice(db: pg.PoolClient, accountId: string, button: string): Promise<string | undefined> {
  const [, item, product] = button.match(/^pick:(\d{1,18}):(\d{1,18})$/) ?? [];
  if (!item || !product) return undefined;
  const { rows } = await db.query("select i.item_key, i.name from basket_items i join baskets b on b.id = i.basket_id where i.id = $1 and b.account_id = $2", [item, accountId]);
  if (!rows[0]) return undefined;
  await choose(db, accountId, rows[0].item_key, product);
  return rows[0].name;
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

async function dealsReply(db: pg.PoolClient, query?: string): Promise<string> {
  const deals = await someDeals(query, 5);
  if (!deals.length) return query ? `לא מצאתי היום מבצע על ${query}.` : "אין לי כרגע מבצעים להציג.";
  const lines = deals.map((d) => {
    const p = d.products[0]!, kilo = p.weighted ? ' לק"ג' : "";
    return `*${d.name}*\n${p.promo!.qty === 1 ? shekels(p.promo!.total) + kilo : promoText(p)} במקום ${shekels(p.price)}${kilo || (p.promo!.qty === 1 ? "" : " ליחידה")}, ${Math.round(d.off * 100)}% הנחה${p.promo!.qty === 1 && p.promo!.limit ? ` (${promoText(p)})` : ""}`;
  });
  return [`🏷️ *${query ? `מבצעים על ${query}` : "מבצעי היום"}, יוחננוף אור יהודה*`, ...lines, `לפי המחירים מ-${await pricesAsOf(db)}. המחיר הקובע הוא בקופה.`].join("\n\n");
}

async function priceReply(db: pg.PoolClient, query: string): Promise<string> {
  const hits = options(await loadShelf(HOME_BRANCH), query, 5);
  if (!hits.length) return `לא מצאתי "${query}" ביוחננוף אור יהודה.`;
  return `*${query}, יוחננוף אור יהודה:*\n${hits.map(formatPrice).join("\n")}\nמחירים מ-${await pricesAsOf(db)}. המחיר הקובע הוא בקופה.`;
}
