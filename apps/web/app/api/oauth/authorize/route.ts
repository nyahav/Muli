import { allow, answerTo, readRequest } from "../../../../lib/agents.ts";

/** The page asks who wants to connect, and then sends the person's answer. */
export async function POST(req: Request) {
  if (!req.headers.get("content-type")?.startsWith("application/json")) return Response.json({ error: "bad request" }, { status: 400 });
  const body = await req.json().catch(() => null), asked = body?.request;
  const who = asked && typeof asked === "object" ? readRequest(asked) : undefined;
  if (!who) return Response.json({ error: "bad request" }, { status: 400 });
  if (body.answer === undefined) return Response.json({ name: who.name, host: who.host, asksWrite: who.asksWrite });
  if (body.answer === "no") return Response.json({ to: answerTo(asked, { error: "access_denied" }) });
  const done = await allow(asked, body.code, who.asksWrite && body.answer === "write");
  return typeof done === "string" ? Response.json({ error: done }, { status: 403 }) : Response.json(done, { headers: { "Cache-Control": "no-store" } });
}
