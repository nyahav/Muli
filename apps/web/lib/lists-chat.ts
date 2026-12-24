import { type ListMessage, MAX_LISTS, MAX_MEMBERS, PRIVATE, countItems, findLists, normalize, parseItems, readLimit, readListMessage } from "@muli/core";
import type pg from "pg";
import { activeBasketId, finishBasket, readBasket, unclaim } from "./basket.ts";
import {
  type Member, type SharedList, type Who, cancelInvites, createInvite, createList, deleteList, findInvite, hasRoom, joinList, leaveList, members, renameList, setLimit,
} from "./lists.ts";
import type { Reply } from "./muli.ts";
import { type RecipeAnswer, readAnswer } from "./recipe-chat.ts";
import { type Draft, dropDraft, readDraft, writeDraft } from "./recipes.ts";

// Lists in chat: making, inviting, joining, leaving and closing. Anything that others feel waits for a yes.

export interface ListAnswer extends RecipeAnswer {
  /** A second message, ready to pass on. */
  forward?: string;
  menu?: Reply["menu"];
  /** Show this list. Null is the private one. */
  open?: SharedList | null;
  /** The rest of the message belongs to the list they just made. */
  rest?: string;
}

const nameOf = (m?: Member) => m?.name ?? "בלי שם";
const GONE = "ההזמנה הזו כבר לא בתוקף. בקשו הזמנה חדשה ממי ששלח לכם אותה.";
const FULL = `הרשימה הזו מלאה: אפשר עד ${MAX_MEMBERS} אנשים.`;
const NO_ROOM = `יש לכם כבר ${MAX_LISTS} רשימות, וזה המקסימום. אפשר לעזוב או למחוק אחת ואז לנסות שוב.`;
const HOW = 'כדי לפתוח רשימה משותפת כתבו למשל "רשימה חדשה: יום הולדת בגן".';
const NONE = `כרגע יש לכם רק את הרשימה הפרטית, ואותה אף אחד אחר לא רואה. ${HOW}`;
const NO = { id: "no", title: "לא עכשיו" };
const buttons = (code: string, list: { id: string; title: string }[]) => list.map((b) => ({ id: `list:${b.id}:${code}`, title: b.title }));
const onlyManager = async (db: pg.PoolClient, list: SharedList, what: string) => ({ text: `${what} יכול רק מי שמנהל את ״${list.name}״. כרגע זה אצל ${nameOf((await members(db, list.id))[0])}.` });

export interface ListContext { who: Who; lists: SharedList[]; /** Muli's own number, for the link. */ muli?: string }
type Kind = "invite" | "who" | "leave" | "delete" | "cancel" | "open";

/** Undefined when the message has nothing to do with lists. "within" is the list they named before a colon. */
export async function listChat(db: pg.PoolClient, ctx: ListContext, message: string, within?: SharedList): Promise<ListAnswer | undefined> {
  const { who, lists } = ctx;
  const said = readListMessage(message);
  if (said?.type === "join") return askToJoin(db, ctx, said.code);
  const open = within ? undefined : await readDraft(db, who.accountId);
  if (open && isOurs(open)) {
    const answer = readAnswer(normalize(message))?.type;
    if (answer === "yes") return agree(db, ctx, open);
    if (answer === "no") return refuse(db, who);
    const limit = open.kind === "limit" ? readLimit(message) : undefined;
    if (limit !== undefined) return agree(db, ctx, open, true, limit);
  }
  const limit = within && readLimit(message);
  if (within && limit !== undefined) {
    if (!within.mine) return onlyManager(db, within, "לקבוע את זה");
    await setLimit(db, within.id, limit);
    return { text: `רשמתי ל״${within.name}״: ${limitText(limit)}.` };
  }
  if (!said) return undefined;
  switch (said.type) {
    case "create": return create(db, ctx, said);
    case "lists": return overview(db, ctx);
    case "unclaim": {
      const off = await unclaim(db, within ? [within] : lists, parseItems(said.items).map((i) => i.key));
      if (!off.length) return lists.length ? { text: `לא מצאתי שאתם רשומים ל: ${said.items}.` } : undefined;
      return { text: `הורדתי אתכם מ: ${off.map((o) => o.name).join(", ")}. עכשיו מישהו אחר יכול להירשם.`, open: lists.find((l) => l.id === off[0]!.list) };
    }
    case "remove": return removeByName(db, ctx, said, within);
    case "rename": {
      const found = within ? [within] : said.list ? named(lists, said.list) : lists.filter((l) => l.mine);
      if (!found.length) return lists.length ? { text: "לא מצאתי רשימה כזו שאתם מנהלים." } : { text: NONE };
      if (found.length > 1) return { text: `לאיזו רשימה לשנות שם? כתבו למשל "${found[0]!.name}: לשנות שם ל-${said.name}".` };
      if (!found[0]!.mine) return onlyManager(db, found[0]!, "לשנות שם");
      if (taken(lists.filter((l) => l !== found[0]), said.name)) return { text: `כבר יש לכם רשימה בשם ״${said.name}״.` };
      await renameList(db, found[0]!, said.name);
      return { text: `מעכשיו הרשימה נקראת ״${said.name}״.` };
    }
  }
  if (within) return act(db, ctx, said.type, within);
  if (said.list) {
    if (said.type === "open" && findLists(said.list, [PRIVATE]).length && !named(lists, said.list).length) return { open: null };
    const found = named(lists, said.list);
    // "להזמין פיצה" is not about a list.
    return !found.length ? (/^רשימ/.test(said.list) ? notFound(ctx, said.list) : undefined) : found.length > 1 ? choose(said.type, found) : act(db, ctx, said.type, found[0]!);
  }
  return !lists.length ? { text: NONE } : lists.length > 1 ? choose(said.type, lists) : act(db, ctx, said.type, lists[0]!);
}

export async function listButton(db: pg.PoolClient, ctx: ListContext, id: string): Promise<ListAnswer | undefined> {
  const [, action, value] = id.match(/^list:([a-z]+):([\w-]+)$/) ?? [];
  if (!action || !value) return undefined;
  if (action === "new") return { text: HOW };
  if (["yes", "carry", "no", "many", "number"].includes(action)) {
    const open = await readDraft(db, ctx.who.accountId);
    if (!open || open.code !== value || !isOurs(open)) return { text: "הכפתור הזה כבר לא בתוקף, אז לא שיניתי כלום." };
    if (action === "number") return { text: "כמה אנשים לכל היותר על אותו מוצר? כתבו מספר, למשל 3." };
    return action === "many" ? agree(db, ctx, open, true, null) : action === "no" ? refuse(db, ctx.who) : agree(db, ctx, open, action === "carry");
  }
  if (action === "open" && value === "0") return { open: null };
  const [listId, person] = value.split("-");
  const list = ctx.lists.find((l) => l.id === listId);
  if (!list) return { text: "הרשימה הזו כבר לא פתוחה אצלכם." };
  if (action === "remove") return askToRemove(db, ctx, list, person ?? "");
  return ["invite", "who", "leave", "delete", "cancel", "open"].includes(action) ? act(db, ctx, action as Kind, list) : undefined;
}

const named = (lists: SharedList[], said: string) => findLists(said, lists.map((l) => l.name)).map((i) => lists[i]!);
const taken = (lists: SharedList[], name: string) => [PRIVATE, ...lists.map((l) => l.name)].some((n) => normalize(n) === normalize(name));

export const notFound = ({ lists }: ListContext, said: string): ListAnswer =>
  ({ text: `לא מצאתי רשימה שנקראת ככה: ${said}. ${lists.length ? `הרשימות המשותפות שלכם: ${lists.map((l) => l.name).join(", ")}.` : HOW}` });

/** The same request, one tap for each list. */
const TITLES: Record<Kind, string> = { invite: "לאיזו רשימה להזמין?", who: "את מי להציג?", leave: "איזו רשימה לעזוב?", delete: "איזו רשימה למחוק?", cancel: "הזמנות של איזו רשימה לבטל?", open: "איזו רשימה לפתוח?" };
export const choose = (kind: Kind, lists: SharedList[]): ListAnswer =>
  ({ text: TITLES[kind], menu: { button: "לבחור רשימה", rows: lists.map((l) => ({ id: `list:${kind}:${l.id}`, title: l.name, description: people(l) })) } });
const people = (l: SharedList) => (l.size === 1 ? "רק אתם בינתיים" : `${l.size} אנשים${l.mine ? ", בניהול שלכם" : ""}`);

async function act(db: pg.PoolClient, ctx: ListContext, kind: Kind, list: SharedList): Promise<ListAnswer> {
  switch (kind) {
    case "open": return { open: list };
    case "who": return show(db, ctx, list);
    case "invite": return invite(db, ctx, list);
    case "cancel": {
      const n = await cancelInvites(db, list.id);
      return { text: !n ? `אין הזמנות פתוחות ל״${list.name}״.` : `ביטלתי את ההזמנות ל״${list.name}״. ${n === 1 ? "הקישור כבר לא עובד" : "הקישורים כבר לא עובדים"}.` };
    }
    case "leave": {
      if (list.size === 1) return askToDelete(db, ctx, list);
      return question(db, ctx, "leave", list, `*לעזוב את ״${list.name}״?*\nהיא תישאר לשאר החברים${list.mine ? ", והניהול יעבר לחבר הוותיק ביותר" : ""}. כדי לחזור צריך הזמנה.`, [{ id: "yes", title: "לעזוב" }, NO]);
    }
    case "delete": return askToDelete(db, ctx, list);
  }
}

// ---------- Questions ----------

const OURS = ["join", "leave", "delete", "finish", "remove", "limit"];
export const limitText = (limit: number | null) => (limit === null ? "כמה אנשים שרוצים על כל מוצר" : limit === 1 ? "אדם אחד על כל מוצר" : `עד ${limit} אנשים על כל מוצר`);
const isOurs = (d: Draft) => OURS.includes(d.kind);

async function question(db: pg.PoolClient, { who }: ListContext, kind: Draft["kind"], list: SharedList | undefined, text: string, choices: { id: string; title: string }[], data: unknown = null): Promise<ListAnswer> {
  const { code } = await writeDraft(db, who.accountId, data, kind, list);
  return { text: `${text}\nאפשר גם לכתוב "כן".`, buttons: buttons(code, choices) };
}

async function refuse(db: pg.PoolClient, who: Who): Promise<ListAnswer> {
  await dropDraft(db, who.accountId);
  return { text: "בסדר, הכול נשאר כמו שהיה." };
}

/** Checks everything again: the list may have changed since the question. A written yes keeps what wasn't bought. */
async function agree(db: pg.PoolClient, ctx: ListContext, draft: Draft, carry = true, limit: number | null = 1): Promise<ListAnswer> {
  const { who, lists } = ctx, data: unknown = draft.dishes;
  await dropDraft(db, who.accountId);
  if (draft.kind === "join") {
    if (!hasRoom(lists)) return { text: NO_ROOM };
    const joined = await joinList(db, who, String(data));
    return typeof joined === "string" ? { text: joined === "full" ? FULL : GONE } : { open: joined, text: `הצטרפתם! 🛒 מביאים משהו מהרשימה? כתבו אותו אחרי שם הרשימה, למשל "${joined.name}: ביצים, קמח", והשם שלכם יופיע לידו. מוצר שעוד לא ברשימה פשוט יתווסף. בלי שם הרשימה, זה נכנס לרשימה הפרטית שלכם.` };
  }
  const list = lists.find((l) => l.id === draft.list?.id);
  if (!list) return { text: "הרשימה הזו כבר לא פתוחה אצלכם." };
  if (draft.kind === "leave") {
    await leaveList(db, list, who.userId);
    return { text: `יצאתם מ״${list.name}״.` };
  }
  if (!list.mine) return onlyManager(db, list, "לעשות את זה");
  if (draft.kind === "limit") {
    await setLimit(db, list.id, limit);
    return { open: list, text: `רשמתי: ${limitText(limit)}. להוספה: "${list.name}: כוסות וצלחות". להזמנת חברים: "להזמין ל${list.name}".` };
  }
  if (draft.kind === "delete") {
    await deleteList(db, list);
    return { text: `מחקתי את ״${list.name}״.` };
  }
  if (draft.kind === "finish") {
    await finishBasket(db, who.accountId, await activeBasketId(db, who.accountId, list), carry, list);
    return { open: list, text: `הסל של ״${list.name}״ נסגר${carry ? ", ומה שלא נקנה עבר לסל הבא" : ""}.` };
  }
  const out = (await members(db, list.id)).slice(1).find((m) => m.id === String(data));
  if (!out) return { text: "לא מצאתי את החבר הזה ברשימה, אז לא שיניתי כלום." };
  await leaveList(db, list, out.id, true);
  return { text: `הסרתי מ״${list.name}״: ${nameOf(out)}. ביטלתי גם הזמנות פתוחות, אם היו.` };
}

/** "למשרד: סל חדש" */
export async function askToFinish(db: pg.PoolClient, ctx: ListContext, list: SharedList): Promise<ListAnswer> {
  if (!list.mine) return onlyManager(db, list, "לסגור את הסל");
  const left = (await readBasket(db, ctx.who.accountId, list)).items.filter((i) => !i.checked).length;
  return question(db, ctx, "finish", list, `*לסגור את הסל של ״${list.name}״?*\n${list.size > 1 ? "הוא ייסגר לכל החברים. " : ""}${left ? `נשארו בו ${countItems(left)}.` : ""}`.trim(),
    left ? [{ id: "carry", title: "לשמור לסל הבא" }, { id: "yes", title: "לסגור בלי לשמור" }, NO] : [{ id: "yes", title: "לסגור" }, NO]);
}

async function askToDelete(db: pg.PoolClient, ctx: ListContext, list: SharedList): Promise<ListAnswer> {
  if (!list.mine) return onlyManager(db, list, "למחוק");
  return question(db, ctx, "delete", list, `*למחוק את ״${list.name}״?*\nהרשימה וכל מה שבה יימחקו${list.size > 1 ? " לכל החברים" : ""}, ואי אפשר לשחזר.`, [{ id: "yes", title: "למחוק" }, NO]);
}

// ---------- Making, inviting and joining ----------

async function create(db: pg.PoolClient, ctx: ListContext, { name, rest }: Extract<ListMessage, { type: "create" }>): Promise<ListAnswer> {
  const { who, lists } = ctx;
  if (!name) return { text: `${HOW} כדי לסגור את הסל הנוכחי ולהתחיל מחדש כתבו "סל חדש".` };
  if (taken(lists, name)) return { text: `כבר יש לכם רשימה בשם ״${name}״.` };
  if (!hasRoom(lists)) return { text: NO_ROOM };
  const list = await createList(db, who.userId, name);
  const { code } = await writeDraft(db, who.accountId, null, "limit", list);
  return {
    open: list, rest, buttons: buttons(code, [{ id: "yes", title: "אדם אחד" }, { id: "number", title: "עד מספר שאקבע" }, { id: "many", title: "בלי הגבלה" }]),
    text: `פתחתי את ״${name}״. חברים שתזמינו יוכלו להירשם למוצרים, והשם שלהם יופיע ליד.\n*כמה אנשים יכולים להירשם לאותו מוצר?*\nאפשר גם לכתוב מספר. עד שתבחרו, זה אדם אחד.`,
  };
}

async function overview(db: pg.PoolClient, { who, lists }: ListContext): Promise<ListAnswer> {
  const count = async (list?: SharedList) => { const n = (await readBasket(db, who.accountId, list)).items.filter((i) => !i.checked).length; return n ? countItems(n) : "ריקה"; };
  const rows = [{ id: "list:open:0", title: PRIVATE, description: `פרטית, ${await count()}` }];
  for (const l of lists) rows.push({ id: `list:open:${l.id}`, title: l.name, description: `${people(l)}, ${await count(l)}` });
  if (hasRoom(lists)) rows.push({ id: "list:new:0", title: "רשימה חדשה", description: "ליום הולדת, לחג, למשרד או לבית" });
  return {
    text: ["*הרשימות שלכם:*", ...rows.slice(0, lists.length + 1).map((r) => `${r.title} (${r.description})`),
      `\nמה שכותבים סתם נכנס תמיד לרשימה הפרטית.${lists[0] ? ` לרשימה אחרת מתחילים בשם שלה, למשל "${lists[0].name}: כוסות".` : ` ${HOW}`}`].join("\n"),
    menu: { button: "לפתוח רשימה", rows },
  };
}

async function invite(db: pg.PoolClient, { who, muli }: ListContext, list: SharedList): Promise<ListAnswer> {
  const code = await createInvite(db, list, who);
  if (!code) return { text: `אין מקום לעוד אנשים ב״${list.name}״: אפשר עד ${MAX_MEMBERS} אנשים.` };
  const words = `הצטרפות ${code}`;
  return {
    text: `ההודעה הבאה היא הזמנה ל״${list.name}״. העבירו אותה לכל מי שתרצו לצרף, גם לקבוצה.\nהיא תקפה ליומיים, וכל מי שהיא מגיעה אליו יכול להצטרף. מי שמצטרף רואה ומעדכן רק את הרשימה הזו, ורואה את השם שלכם בוואטסאפ. הרשימה הפרטית, המתכונים והתפריט נשארים רק שלכם.\nהתחרטתם? כתבו "${list.name}: לבטל הזמנה".`,
    forward: [
      `🛒 ${who.name ? `הזמנה מ${/^[א-ת]/.test(who.name) ? "" : "-"}${who.name}` : "הזמנה"} לרשימת הקניות המשותפת ״${list.name}״, אצל מלי בוואטסאפ.`,
      muli ? `לוחצים על הקישור ושולחים את ההודעה שמחכה שם:\nhttps://wa.me/${muli}?text=${encodeURIComponent(words)}` : `כדי להצטרף שולחים למלי: ${words}`,
      "ההזמנה תקפה ליומיים.",
    ].join("\n"),
  };
}

async function askToJoin(db: pg.PoolClient, ctx: ListContext, code: string): Promise<ListAnswer> {
  const invite = await findInvite(db, { code });
  if (!invite) return { text: GONE };
  if (ctx.lists.some((l) => l.id === invite.listId)) return { text: `אתם כבר ב״${invite.listName}״. העבירו את ההזמנה למי שתרצו לצרף.` };
  if (!hasRoom(ctx.lists)) return { text: NO_ROOM };
  if ((await members(db, invite.listId)).length >= MAX_MEMBERS) return { text: FULL };
  return question(db, ctx, "join", undefined, [
    `*להצטרף לרשימה המשותפת ״${invite.listName}״${invite.from ? `, בהזמנה של ${invite.from}` : ""}?*`,
    "תראו ותעדכנו אותה יחד, כאן ובדף. החברים יראו את השם שלכם בוואטסאפ ומה הוספתם לרשימה הזו.",
    "הרשימה הפרטית, המתכונים והתפריט שלכם נשארים רק שלכם.",
  ].join("\n"), [{ id: "yes", title: "להצטרף" }, NO], invite.id);
}

// ---------- Members ----------

async function show(db: pg.PoolClient, { who }: ListContext, list: SharedList): Promise<ListAnswer> {
  const all = await members(db, list.id), others = all.slice(1);
  const lines = all.map((m, i) => { const notes = [m.id === who.userId && "אתם", i === 0 && "ניהול"].filter(Boolean).join(", "); return `${m.id === who.userId ? who.name ?? nameOf(m) : nameOf(m)}${notes && ` (${notes})`}`; });
  const remove = list.mine && others.length > 0;
  return {
    text: [`*״${list.name}״, ${all.length} מתוך ${MAX_MEMBERS}:*`, ...lines, `\nלצירוף: "להזמין ל${list.name}".${remove ? ` להסרה בחרו מהכפתור${others.length > 10 ? `, או כתבו "${list.name}: להסיר את" ואת השם` : ""}.` : ""}`].join("\n"),
    ...(remove && { menu: { button: "להסיר מהרשימה", rows: others.slice(0, 10).map((m) => ({ id: `list:remove:${list.id}-${m.id}`, title: [...nameOf(m)].slice(0, 24).join(""), description: "אשאל שוב לפני שאסיר" })) } }),
  };
}

/** Undefined when nobody has this name, because it may be a grocery. */
async function removeByName(db: pg.PoolClient, ctx: ListContext, said: Extract<ListMessage, { type: "remove" }>, within?: SharedList): Promise<ListAnswer | undefined> {
  const wanted = said.person, found: { list: SharedList; member: Member }[] = [];
  for (const list of within ? [within] : said.list ? named(ctx.lists, said.list) : ctx.lists) {
    const all = await members(db, list.id), called = (m: Member) => normalize(m.name ?? "");
    const exact = all.filter((m) => called(m) === wanted);
    for (const member of exact.length ? exact : all.filter((m) => called(m).split(" ")[0] === wanted)) found.push({ list, member });
  }
  if (!found.length) return undefined;
  if (found.length === 1) return askToRemove(db, ctx, found[0]!.list, found[0]!.member.id);
  const lists = [...new Set(found.map((f) => f.list))];
  return lists.length === 1 ? show(db, ctx, lists[0]!) : choose("who", lists);
}

async function askToRemove(db: pg.PoolClient, ctx: ListContext, list: SharedList, id: string): Promise<ListAnswer> {
  if (id === ctx.who.userId) return act(db, ctx, "leave", list);
  if (!list.mine) return onlyManager(db, list, "להסיר");
  const out = (await members(db, list.id)).find((m) => m.id === id);
  if (!out) return { text: "לא מצאתי את החבר הזה ברשימה." };
  return question(db, ctx, "remove", list, `*להסיר מ״${list.name}״: ${nameOf(out)}?*\nהרשימה תיסגר שם מיד, בצ'אט ובדף. מה שכבר נוסף יישאר בה.`, [{ id: "yes", title: "להסיר" }, NO], id);
}
