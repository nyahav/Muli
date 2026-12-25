import { sessionAccount } from "../../../lib/access.ts";
import { agentsOf, createKey, disconnect } from "../../../lib/agents.ts";
import { pool } from "../../../lib/db.ts";

const isJson = (req: Request) => req.headers.get("content-type")?.startsWith("application/json");

/** Makes a key. Needs the code from WhatsApp, and not a session: a link to the settings lives for a week and may reach others. */
export async function POST(req: Request) {
  const body = isJson(req) ? await req.json().catch(() => null) : null;
  if (!body) return Response.json({ error: "bad request" }, { status: 400 });
  const made = await createKey(body.code, body.name, body.write === true);
  return typeof made === "string" ? Response.json({ error: made }, { status: 403 }) : Response.json(made, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(req: Request) {
  const account = await sessionAccount();
  if (!account) return Response.json({ error: "signed out" }, { status: 401 });
  const id = isJson(req) ? (await req.json().catch(() => null))?.id : undefined;
  if (typeof id !== "string" || !/^\d{1,18}$/.test(id)) return Response.json({ error: "bad request" }, { status: 400 });
  await disconnect(account, id);
  return Response.json({ agents: await agentsOf(pool, account) });
}
