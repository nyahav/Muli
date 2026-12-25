import { createHash, randomInt } from "node:crypto";
import { INVITE_LENGTH, INVITE_LETTERS, MAX_LISTS, MAX_MEMBERS } from "@muli/core";
import type pg from "pg";

// Shared lists. The private list, recipes, week and choices stay with each person's account and never pass through here.

const INVITE_HOURS = 48;

/** One person. The name is from their WhatsApp profile. */
export interface Who { accountId: string; userId: string; name?: string }
export interface SharedList { id: string; name: string; /** They manage it: finish, rename, remove and delete. */ mine: boolean; size: number; /** How many people may sign up for one item. Null is no limit. */ limit: number | null }
export interface Member { id: string; name: string | null }

/** One change at a time for this person, and for the shared lists they are on. Always in the same order, so nobody waits in a circle. */
export async function lockChat(db: pg.PoolClient, { accountId, userId }: Who): Promise<SharedList[]> {
  await db.query("select set_config('muli.user', $1, true)", [userId]); // the database notes who added what
  await db.query("select 1 from accounts where id = $1 for update", [accountId]);
  await db.query("select 1 from lists where id in (select list_id from list_members where user_id = $1) order by id for update", [userId]);
  return myLists(db, userId); // read again: they may have been removed while waiting
}

/** The same for one list on the page. Undefined when they are not on it. */
export async function lockList(db: pg.PoolClient, accountId: string, listId: string): Promise<SharedList | undefined> {
  const userId = (await db.query("select id from users where account_id = $1", [accountId])).rows[0]?.id;
  if (!userId) return undefined;
  await db.query("select set_config('muli.user', $1, true)", [userId]);
  await db.query("select 1 from lists where id = $1 for update", [listId]);
  return (await myLists(db, userId)).find((l) => l.id === listId);
}

const MANAGER = "(select m.user_id from list_members m where m.list_id = l.id order by m.joined_at, m.user_id limit 1)";

export async function myLists(db: pg.PoolClient, userId: string): Promise<SharedList[]> {
  return (await db.query(
    `select l.id, l.name, ${MANAGER} = $1 as mine, (select count(*)::int from list_members m where m.list_id = l.id) as size, l.max_claims as "limit"
     from lists l join list_members me on me.list_id = l.id and me.user_id = $1 order by me.joined_at, l.id`, [userId])).rows;
}

/** The manager comes first. */
export async function members(db: pg.PoolClient, listId: string): Promise<Member[]> {
  return (await db.query("select u.id, u.name from list_members m join users u on u.id = m.user_id where m.list_id = $1 order by m.joined_at, u.id", [listId])).rows;
}

export const userOf = async (db: pg.PoolClient): Promise<string> => (await db.query("select muli_user() as id")).rows[0].id;

/** Other people wrote this name, so it can't bring formatting or line breaks into a message. */
export function cleanName(name: unknown): string | undefined {
  if (typeof name !== "string") return undefined;
  return [...name.replace(/[*_~`\p{C}\s]+/gu, " ").trim()].slice(0, 30).join("").trim() || undefined;
}

// ---------- Making and changing a list ----------

/** The private list counts too. */
export const hasRoom = (lists: SharedList[]) => lists.length + 1 < MAX_LISTS;

export async function createList(db: pg.PoolClient, userId: string, name: string): Promise<SharedList> {
  const id = (await db.query("insert into lists (name) values ($1) returning id", [name])).rows[0].id;
  await db.query("insert into list_members (list_id, user_id) values ($1, $2)", [id, userId]);
  return { id, name, mine: true, size: 1, limit: 1 };
}
export async function setLimit(db: pg.PoolClient, listId: string, limit: number | null): Promise<void> {
  await db.query("update lists set max_claims = $2 where id = $1", [listId, limit]);
}
export async function renameList(db: pg.PoolClient, list: SharedList, name: string): Promise<void> {
  await tellOthers(db, list.id, `הרשימה ״${list.name}״ נקראת עכשיו ״${name}״.`);
  await db.query("update lists set name = $2 where id = $1", [list.id, name]);
}
export async function deleteList(db: pg.PoolClient, list: SharedList): Promise<void> {
  await tellOthers(db, list.id, `הרשימה ״${list.name}״ נמחקה.`);
  await db.query("delete from lists where id = $1", [list.id]);
}

// ---------- Invitations ----------

const hash = (code: string) => createHash("sha256").update(code).digest("hex");

/** One code for everyone it is passed on to. Undefined when the list is full. */
export async function createInvite(db: pg.PoolClient, list: SharedList, { userId, name }: Who): Promise<string | undefined> {
  await db.query("delete from invites where list_id = $1 and expires_at < now()", [list.id]);
  if (list.size >= MAX_MEMBERS) return undefined;
  const code = Array.from({ length: INVITE_LENGTH }, () => INVITE_LETTERS[randomInt(INVITE_LETTERS.length)]).join("");
  await db.query("insert into invites values ($1, $2, $3, now() + make_interval(hours => $4))", [hash(code), list.id, userId, INVITE_HOURS]);
  await db.query("update users set name = coalesce($2, name) where id = $1", [userId, name ?? null]); // the guest sees who invited them
  return code;
}
export async function cancelInvites(db: pg.PoolClient, listId: string): Promise<number> {
  return (await db.query("delete from invites where list_id = $1 and expires_at > now()", [listId])).rowCount ?? 0;
}

export interface Invite { id: string; listId: string; listName: string; from: string | null }
export async function findInvite(db: pg.PoolClient, by: { code: string } | { id: string }): Promise<Invite | undefined> {
  return (await db.query(
    `select i.code_hash as id, l.id as "listId", l.name as "listName", u.name as "from"
     from invites i join lists l on l.id = i.list_id join users u on u.id = i.created_by where i.code_hash = $1 and i.expires_at > now()`,
    ["code" in by ? hash(by.code) : by.id])).rows[0];
}

export async function joinList(db: pg.PoolClient, { userId, name }: Who, inviteId: string): Promise<SharedList | "gone" | "full"> {
  const invite = await findInvite(db, { id: inviteId });
  if (!invite) return "gone";
  await db.query("select 1 from lists where id = $1 for update", [invite.listId]);
  const now = await members(db, invite.listId);
  if (now.some((m) => m.id === userId)) return "gone";
  if (now.length >= MAX_MEMBERS) return "full";
  if (!(await findInvite(db, { id: inviteId }))) return "gone"; // cancelled while waiting for the list
  await db.query("insert into list_members (list_id, user_id) values ($1, $2)", [invite.listId, userId]);
  await db.query("update users set name = coalesce($2, name) where id = $1", [userId, name ?? null]);
  return { id: invite.listId, name: invite.listName, mine: false, size: now.length + 1, limit: (await db.query("select max_claims from lists where id = $1", [invite.listId])).rows[0].max_claims };
}

// ---------- Leaving ----------

/** Takes someone off a list. Their page loses it at once, because every request checks who is on it. */
export async function leaveList(db: pg.PoolClient, list: SharedList, userId: string, removed = false): Promise<void> {
  const [manager] = await members(db, list.id);
  await db.query("delete from list_members where list_id = $1 and user_id = $2", [list.id, userId]);
  await db.query("delete from item_claims c using basket_items i, baskets b where c.item_id = i.id and i.basket_id = b.id and b.list_id = $1 and c.user_id = $2", [list.id, userId]);
  await db.query("delete from invites where list_id = $1 and ($3 or created_by = $2)", [list.id, userId, removed]); // someone removed may have seen any open code
  await db.query("delete from recipe_drafts where list_id = $1 and account_id = (select account_id from users where id = $2)", [list.id, userId]);
  if (removed) await tell(db, [userId], `הוסרתם מהרשימה ״${list.name}״.`);
  await afterLeaving(db, list, manager);
}

/** "מחק אותי": the person and everything private. Shared lists stay for the others, and go only with their last member. */
export async function deletePerson(db: pg.PoolClient, { accountId }: Who, lists: SharedList[]): Promise<void> {
  const managers = new Map<string, Member | undefined>();
  for (const l of lists) managers.set(l.id, (await members(db, l.id))[0]);
  await db.query("delete from accounts where id = $1", [accountId]);
  for (const l of lists) await afterLeaving(db, l, managers.get(l.id));
}

async function afterLeaving(db: pg.PoolClient, list: SharedList, manager?: Member): Promise<void> {
  const left = await members(db, list.id);
  if (!left.length) { await db.query("delete from lists where id = $1", [list.id]); return; }
  // No name: they may have asked to be forgotten.
  await tell(db, left.map((m) => m.id), `מישהו כבר לא ברשימה ״${list.name}״.`);
  if (left[0]!.id !== manager?.id) await tell(db, [left[0]!.id], `הניהול של ״${list.name}״ עבר אליכם.`);
}

// ---------- What the others did ----------

/** Said once, with their next answer. Muli never writes first. */
export async function tell(db: pg.PoolClient, users: string[], text: string): Promise<void> {
  await db.query("update users set notice = right(concat_ws(E'\\n', notice, $2::text), 600) where id = any($1) and strpos(coalesce(notice, ''), $2) = 0", [users, text]);
}
export async function tellOthers(db: pg.PoolClient, listId: string, text: string): Promise<void> {
  await tell(db, (await db.query("select user_id as id from list_members where list_id = $1 and user_id is distinct from muli_user()", [listId])).rows.map((r) => r.id), text);
}

export async function tellManager(db: pg.PoolClient, listId: string, text: string): Promise<void> {
  const [manager] = await members(db, listId);
  if (manager) await tell(db, [manager.id], text);
}

const SHOWN = 6;
const LIMIT = 1024; // WhatsApp's limit for text above a button

/** Puts what changed since this person's last answer above the new one. */
export async function withNews<T extends { text: string }>(db: pg.PoolClient, userId: string, reply: T): Promise<T> {
  const me = (await db.query("select notice from users where id = $1", [userId])).rows[0];
  if (!me) return reply;
  const { rows: joined } = await db.query<{ list: string; names: string[] }>(
    `select l.name as list, array_agg(coalesce(u.name, 'בלי שם') order by o.joined_at) as names from list_members m join lists l on l.id = m.list_id
     join list_members o on o.list_id = l.id and o.user_id <> $1 and o.joined_at > greatest(m.seen_at, m.joined_at) join users u on u.id = o.user_id
     where m.user_id = $1 group by l.id order by l.id`, [userId]);
  const { rows: added } = await db.query<{ list: string; items: string[]; count: number }>(
    `select l.name as list, array_agg(i.name || ' (' || coalesce(u.name, 'בלי שם') || ')' order by i.id) as items, count(*)::int as count
     from list_members m join lists l on l.id = m.list_id join baskets b on b.list_id = l.id and b.status <> 'done' join basket_items i on i.basket_id = b.id
     join users u on u.id = i.added_by
     where m.user_id = $1 and u.id <> $1 and i.checked_at is null and i.added_at > m.seen_at group by l.id order by l.id`, [userId]);
  const some = (all: string[]) => `${all.slice(0, SHOWN).join(", ")}${all.length > SHOWN ? ` ועוד ${all.length - SHOWN}` : ""}`;
  const news = (short: boolean) => [
    me.notice,
    ...joined.map((j) => (short ? `ב״${j.list}״ יש חברים חדשים: ${j.names.length}.` : `הצטרפו ל״${j.list}״: ${some(j.names)}.`)),
    ...added.map((a) => `*חדש ב״${a.list}״:* ${short ? (a.count === 1 ? "פריט אחד" : `${a.count} פריטים`) : some(a.items)}`),
  ].filter(Boolean).join("\n");
  const above = (short: boolean) => { const n = news(short); return n ? `${n}\n\n${reply.text}` : reply.text; };
  const text = [above(false), above(true)].find((t) => t.length <= LIMIT) ?? (reply.text.length > LIMIT ? above(true) : undefined);
  // Too long for a message with buttons: the answer matters more, and the news waits for the next one.
  if (text === undefined) return reply;
  await db.query("update list_members set seen_at = clock_timestamp() where user_id = $1", [userId]);
  await db.query("update users set notice = null where id = $1", [userId]);
  return { ...reply, text };
}

/** Names are kept only while others can see them. */
export async function rememberName(db: pg.PoolClient, userId: string, name?: string): Promise<void> {
  await db.query(
    `update users u set name = case when exists (select 1 from list_members m join list_members o on o.list_id = m.list_id and o.user_id <> m.user_id where m.user_id = u.id)
       or exists (select 1 from invites i where i.created_by = u.id and i.expires_at > now()) then coalesce($2, name) end where id = $1`, [userId, name ?? null]);
}
