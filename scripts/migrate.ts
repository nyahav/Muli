// Applies db/migrations in order, each once. Works on any Postgres. Run: npm run db:migrate
import { readFileSync, readdirSync } from "node:fs";
import pg from "pg";

const dir = new URL("../db/migrations/", import.meta.url);
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  await db.query("select pg_advisory_lock(7411)"); // two servers starting together must not collide
  await db.query("create table if not exists migrations (name text primary key, applied_at timestamptz not null default now())");
  const done = new Set((await db.query("select name from migrations")).rows.map((r) => r.name));
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(name)) continue;
    await db.query("begin");
    await db.query(readFileSync(new URL(name, dir), "utf8"));
    await db.query("insert into migrations (name) values ($1)", [name]);
    await db.query("commit");
    console.log("applied", name);
  }
  console.log("database is up to date");
} finally {
  await db.end();
}
