import { openSession } from "../../../lib/access.ts";

export async function POST(req: Request) {
  // Other sites can't send this content type here, so they can't sign someone into a list that isn't theirs.
  if (!req.headers.get("content-type")?.startsWith("application/json")) return Response.json({ error: "bad request" }, { status: 400 });
  const token = (await req.json().catch(() => null))?.token;
  const owner = typeof token === "string" && /^[\w-]{22}$/.test(token) ? await openSession(token) : undefined;
  return owner ? Response.json({ owner }) : Response.json({ error: "expired" }, { status: 401 });
}
