import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { INVITE_LETTERS } from "@muli/core";
import type pg from "pg";
import { type Db, pool } from "./db.ts";
import { cleanName, tell } from "./lists.ts";

// Who may connect a personal agent, and what it may do. The tools themselves are in agent-tools.ts.
// Proof of who is connecting is a code from the WhatsApp chat, so it works in any browser and on any device.

const CODE_LENGTH = 8, CODE_MINUTES = 10, GRANT_MINUTES = 2, UNUSED_DAYS = 90;
export const MAX_AGENTS = 5;
const hash = (secret: string) => createHash("sha256").update(secret).digest("hex");

export interface Agent { id: string; name: string; canWrite: boolean; /** "25.12.2026", by Israel's clock. */ used: string }
export interface Access { keyId: string; accountId: string; canWrite: boolean }

/** This server's own address, and the one agents connect to. */
export function baseUrl(): string {
  const base = process.env.PUBLIC_URL;
  if (!base) throw new Error("PUBLIC_URL is missing");
  return base.replace(/\/$/, "");
}
export const mcpUrl = () => `${baseUrl()}/api/mcp`;

// ---------- The code from WhatsApp ----------

/** A new code replaces the one before it. */
export async function createCode(db: Db, accountId: string): Promise<string> {
  const code = Array.from({ length: CODE_LENGTH }, () => INVITE_LETTERS[randomInt(INVITE_LETTERS.length)]).join("");
  await db.query(
    `insert into agent_codes values ($1, $2, now() + make_interval(mins => $3))
     on conflict (account_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at`, [accountId, hash(code), CODE_MINUTES]);
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** Uses the code up. Undefined when it is wrong, old or used. */
async function spendCode(db: pg.PoolClient, said: unknown): Promise<string | undefined> {
  const code = typeof said === "string" ? said.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
  if (code.length !== CODE_LENGTH) return undefined;
  return (await db.query("delete from agent_codes where code_hash = $1 and expires_at > now() returning account_id", [hash(code)])).rows[0]?.account_id;
}

// ---------- Keys ----------

type Refused = "code" | "full";

/** Everything here either happens completely or not at all, and a full account keeps its code. */
async function withCode<T>(said: unknown, then: (db: pg.PoolClient, accountId: string) => Promise<T>): Promise<T | Refused> {
  const db = await pool.connect();
  try {
    await db.query("begin");
    const accountId = await spendCode(db, said);
    const refused: Refused | undefined = !accountId ? "code" : (await isFull(db, accountId)) ? "full" : undefined;
    if (refused) { await db.query("rollback"); return refused; }
    const done = await then(db, accountId!);
    await db.query("commit");
    return done;
  } catch (e) {
    await db.query("rollback");
    throw e;
  } finally { db.release(); }
}

async function isFull(db: pg.PoolClient, accountId: string): Promise<boolean> {
  await db.query("select 1 from accounts where id = $1 for update", [accountId]); // two at once can't both be the fifth
  await db.query("delete from agent_keys where account_id = $1 and last_used_at < now() - make_interval(days => $2)", [accountId, UNUSED_DAYS]);
  return (await db.query("select count(*)::int as n from agent_keys where account_id = $1", [accountId])).rows[0].n >= MAX_AGENTS;
}

async function addKey(db: pg.PoolClient, accountId: string, name: string, canWrite: boolean): Promise<string> {
  const key = `muli_${randomBytes(32).toString("base64url")}`;
  await db.query("insert into agent_keys (key_hash, account_id, name, can_write) values ($1, $2, $3, $4)", [hash(key), accountId, name, canWrite]);
  const users = (await db.query("select id from users where account_id = $1", [accountId])).rows.map((r) => r.id);
  await tell(db, users, `🔌 סוכן חדש חובר לרשימות שלכם: ״${name}״, ${canWrite ? "קריאה, הוספה וסימון" : "קריאה בלבד"}. לא אתם? כתבו "הגדרות" ונתקו אותו.`);
  return key;
}

/** For agents that ask for a key. It is shown once. */
export const createKey = (code: unknown, name: unknown, canWrite: boolean): Promise<{ key: string } | Refused> =>
  withCode(code, async (db, accountId) => ({ key: await addKey(db, accountId, cleanName(name) ?? "סוכן אישי", canWrite) }));

/** Who this key belongs to. Undefined when it was disconnected, or nobody used it for a long time. */
export async function readKey(header: string | null): Promise<Access | undefined> {
  const key = header?.match(/^Bearer +(muli_[\w-]{43})$/i)?.[1];
  if (!key) return undefined;
  const { rows } = await pool.query(
    `update agent_keys set last_used_at = now() where key_hash = $1 and last_used_at > now() - make_interval(days => $2) returning id, account_id, can_write`, [hash(key), UNUSED_DAYS]);
  return rows[0] && { keyId: rows[0].id, accountId: rows[0].account_id, canWrite: rows[0].can_write };
}

export async function agentsOf(db: Db, accountId: string): Promise<Agent[]> {
  return (await db.query(
    `select id, name, can_write as "canWrite", to_char(last_used_at at time zone 'Asia/Jerusalem', 'DD.MM.YYYY') as used from agent_keys
     where account_id = $1 and last_used_at > now() - make_interval(days => $2) order by id`, [accountId, UNUSED_DAYS])).rows;
}

export async function disconnect(accountId: string, id: string): Promise<void> {
  await pool.query("delete from agent_keys where account_id = $1 and id = $2", [accountId, id]);
}
export async function revoke(key: string): Promise<void> {
  await pool.query("delete from agent_keys where key_hash = $1", [hash(key)]);
}

// ---------- OAuth: the agent opens a page of Muli instead of asking for a key ----------

interface Client { name: string; redirects: string[] }

/** Back to an https page, or to a program on the person's own computer. */
function isSafeReturn(uri: unknown): uri is string {
  if (typeof uri !== "string" || uri.length > 500 || !URL.canParse(uri)) return false;
  const u = new URL(uri);
  if (u.username || u.password || u.hash) return false;
  return u.protocol === "https:" || (u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname));
}

const sign = (body: string) => {
  const key = process.env.PHONE_HASH_KEY;
  if (!key) throw new Error("PHONE_HASH_KEY is missing");
  return createHmac("sha256", key).update(`agent-client:${body}`).digest("base64url");
};

/** Any program may register, so nothing is stored: the id itself carries its details, signed. */
export function registerClient(asked: { client_name?: unknown; redirect_uris?: unknown } | null): { id: string } & Client | undefined {
  const redirects = asked?.redirect_uris;
  if (!Array.isArray(redirects) || !redirects.length || redirects.length > 5 || !redirects.every(isSafeReturn)) return undefined;
  const client: Client = { name: cleanName(asked?.client_name) ?? "סוכן אישי", redirects };
  const body = Buffer.from(JSON.stringify(client)).toString("base64url");
  return { id: `${body}.${sign(body)}`, ...client };
}

function readClient(id: unknown): Client | undefined {
  if (typeof id !== "string" || id.length > 6000) return undefined;
  const [body = "", signature = ""] = id.split(".");
  const right = Buffer.from(sign(body)), said = Buffer.from(signature);
  if (right.length !== said.length || !timingSafeEqual(right, said)) return undefined;
  return JSON.parse(Buffer.from(body, "base64url").toString());
}

export interface Request { client_id?: unknown; redirect_uri?: unknown; response_type?: unknown; code_challenge?: unknown; code_challenge_method?: unknown; state?: unknown; resource?: unknown; scope?: unknown }

/** Who asks, and where the answer would go. Undefined means the request is not right, and nobody may be sent to its address. */
export function readRequest(r: Request): { name: string; host: string; redirect: string; asksWrite: boolean } | undefined {
  const client = readClient(r.client_id);
  if (!client || typeof r.redirect_uri !== "string" || !client.redirects.some((u) => sameReturn(u, r.redirect_uri as string))) return undefined;
  if (r.response_type !== "code" || r.code_challenge_method !== "S256" || typeof r.code_challenge !== "string" || !/^[\w-]{43}$/.test(r.code_challenge)) return undefined;
  if (r.resource !== undefined && !isUs(r.resource)) return undefined;
  if (r.state !== undefined && (typeof r.state !== "string" || r.state.length > 2000)) return undefined;
  return { name: client.name, host: new URL(r.redirect_uri).host, redirect: r.redirect_uri, asksWrite: typeof r.scope !== "string" || !r.scope || r.scope.split(" ").includes("write") };
}

/** A program on the person's computer gets a new port each time. */
function sameReturn(registered: string, asked: string): boolean {
  if (registered === asked) return true;
  if (!isSafeReturn(asked)) return false;
  const a = new URL(registered), b = new URL(asked);
  if (a.protocol !== "http:") return false;
  a.port = b.port = "";
  return a.href === b.href;
}
const isUs = (resource: unknown) => typeof resource === "string" && [mcpUrl(), baseUrl()].includes(resource.replace(/\/$/, ""));

/** The address that sends the person back to the agent. */
export function answerTo(r: Request, answer: Record<string, string>): string {
  const u = new URL(r.redirect_uri as string);
  for (const [k, v] of Object.entries({ ...answer, ...(typeof r.state === "string" && { state: r.state }), iss: baseUrl() })) u.searchParams.set(k, v);
  return u.href;
}

/** The person agreed, and typed the code from WhatsApp. */
export const allow = (r: Request, code: unknown, canWrite: boolean): Promise<{ to: string } | Refused> =>
  withCode(code, async (db, accountId) => {
    const { name, redirect } = readRequest(r)!, grant = randomBytes(32).toString("base64url");
    await db.query("delete from agent_grants where expires_at < now()");
    await db.query("insert into agent_grants values ($1,$2,$3,$4,$5,$6,$7, now() + make_interval(mins => $8))", [hash(grant), accountId, hash(r.client_id as string), name, canWrite, redirect, r.code_challenge, GRANT_MINUTES]);
    return { to: answerTo(r, { code: grant }) };
  });

/** The agent trades what it got for its key. Works once, only for the program that asked. */
export async function trade(form: URLSearchParams): Promise<{ key: string; canWrite: boolean } | undefined> {
  const code = form.get("code"), verifier = form.get("code_verifier"), client = form.get("client_id"), resource = form.get("resource");
  if (!code || !verifier || !client || !readClient(client) || (resource !== null && !isUs(resource))) return undefined;
  const db = await pool.connect();
  try {
    await db.query("begin");
    const g = (await db.query("delete from agent_grants where grant_hash = $1 and expires_at > now() returning *", [hash(code)])).rows[0];
    const right = g && g.client_id === hash(client) && g.redirect_uri === form.get("redirect_uri") && g.challenge === createHash("sha256").update(verifier).digest("base64url");
    // A wrong try also uses the code up.
    const key = right && !(await isFull(db, g.account_id)) ? await addKey(db, g.account_id, g.name, g.can_write) : undefined;
    await db.query("commit");
    return key ? { key, canWrite: g.can_write } : undefined;
  } catch (e) {
    await db.query("rollback");
    throw e;
  } finally { db.release(); }
}

// ---------- Not too fast ----------

const PER_MINUTE = 60;
const seen = new Map<string, { since: number; count: number }>();

/** True when this connection asked too much in the last minute. Kept in memory: there is one server. */
export function tooFast(id: string, now = Date.now()): boolean {
  for (const [k, v] of seen) if (now - v.since >= 60_000) seen.delete(k);
  const mine = seen.get(id) ?? { since: now, count: 0 };
  seen.set(id, mine);
  return ++mine.count > PER_MINUTE;
}
