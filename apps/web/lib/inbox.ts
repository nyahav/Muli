import { createHmac } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { pool } from "./db.ts";
import { type Incoming, type Reply, respond } from "./muli.ts";
import { HOME_BRANCH } from "./prices.ts";
import type { Inbound } from "./whatsapp.ts";

const WAIT_MS = Number(process.env.MULI_WAIT_MS ?? 1000);

function phoneHash(phone: string): string {
  const key = process.env.PHONE_HASH_KEY;
  if (!key) throw new Error("PHONE_HASH_KEY is missing");
  return createHmac("sha256", key).update(phone).digest("hex");
}

/** Stores a message once. Returns undefined when Meta sent us a repeat. */
export async function store(m: Inbound): Promise<{ messageId: string; userId: string } | undefined> {
  const hash = phoneHash(m.from);
  const db = await pool.connect();
  try {
    await db.query("begin");
    await db.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [hash]);
    let userId = (await db.query("select id from users where phone_hash = $1", [hash])).rows[0]?.id;
    if (!userId) {
      const account = (await db.query("insert into accounts (home_branch_id) select id from branches where id = $1 returning id", [HOME_BRANCH])).rows[0]
        ?? (await db.query("insert into accounts default values returning id")).rows[0];
      userId = (await db.query("insert into users (account_id, phone_hash) values ($1, $2) returning id", [account.id, hash])).rows[0].id;
    }
    const saved = await db.query(
      "insert into inbound_messages (wa_message_id, user_id, type, body) values ($1,$2,$3,$4) on conflict do nothing returning id",
      [m.id, userId, m.type, m.text ?? null]);
    await db.query("commit");
    return saved.rows[0] && { messageId: saved.rows[0].id, userId };
  } catch (e) {
    await db.query("rollback");
    throw e;
  } finally {
    db.release();
  }
}

/** Gives the person a moment to send another line, then answers everything at once. A tap is complete, so it never waits. */
export async function answer(saved: { messageId: string; userId: string }, tapped = false): Promise<Reply | undefined> {
  if (!tapped) await sleep(WAIT_MS);
  const db = await pool.connect();
  try {
    await db.query("begin");
    await db.query("select pg_advisory_xact_lock($1)", [saved.userId]);
    const { rows } = await db.query<Incoming & { id: string }>(
      "select id, type, body from inbound_messages where user_id = $1 and processed_at is null order by id", [saved.userId]);
    // A newer message has its own timer and will answer for all of them.
    if (rows.at(-1)?.id !== saved.messageId) {
      await db.query("rollback");
      return undefined;
    }
    const user = (await db.query("select account_id from users where id = $1", [saved.userId])).rows[0];
    await db.query("select 1 from accounts where id = $1 for update", [user.account_id]); // the list page may be saving too
    const seen = await db.query("select 1 from inbound_messages where user_id = $1 and processed_at is not null limit 1", [saved.userId]);
    await db.query("update inbound_messages set processed_at = now() where id = any($1)", [rows.map((r) => r.id)]);
    const reply = await respond(db, user.account_id, !seen.rowCount, rows);
    await db.query("commit");
    return reply;
  } catch (e) {
    await db.query("rollback");
    throw e;
  } finally {
    db.release();
  }
}
