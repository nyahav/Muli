import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { type Db, pool } from "./db.ts";

const COOKIE = "muli";
const SESSION_DAYS = 30;
const hash = (secret: string) => createHash("sha256").update(secret).digest("hex");

/** A private link that works for 7 days. The secret sits after "#", so servers and logs never see it. */
export async function createLink(db: Db, accountId: string, page: "l" | "recipes" | "week" | "deals" | "settings" | "history" = "l"): Promise<string | undefined> {
  const base = process.env.PUBLIC_URL;
  if (!base) return undefined;
  const token = randomBytes(16).toString("base64url");
  await db.query("delete from web_links where account_id = $1 and expires_at < now()", [accountId]);
  await db.query("insert into web_links values ($1, $2, now() + interval '7 days')", [hash(token), accountId]);
  return `${base.replace(/\/$/, "")}/${page}#${token}`;
}

/** Trades a link for a session. Returns an opaque id, so the page can tell accounts apart. */
export async function openSession(token: string): Promise<string | undefined> {
  const { rows } = await pool.query("select account_id from web_links where token_hash = $1 and expires_at > now()", [hash(token)]);
  if (!rows[0]) return undefined;
  const secret = randomBytes(32).toString("base64url");
  await pool.query("delete from web_sessions where expires_at < now()");
  await pool.query("insert into web_sessions values ($1, $2, now() + make_interval(days => $3))", [hash(secret), rows[0].account_id, SESSION_DAYS]);
  (await cookies()).set(COOKIE, secret, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: SESSION_DAYS * 86_400 });
  return hash(`owner:${rows[0].account_id}:${process.env.PHONE_HASH_KEY}`).slice(0, 16);
}

export async function sessionAccount(): Promise<string | undefined> {
  const secret = (await cookies()).get(COOKIE)?.value;
  if (!secret) return undefined;
  const { rows } = await pool.query("select account_id from web_sessions where session_hash = $1 and expires_at > now()", [hash(secret)]);
  return rows[0]?.account_id;
}
