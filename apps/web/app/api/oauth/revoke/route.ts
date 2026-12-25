import { revoke } from "../../../../lib/agents.ts";

/** The agent gives its key back. The answer is the same for a key we don't know. */
export async function POST(req: Request) {
  const key = new URLSearchParams((await req.text()).slice(0, 5_000)).get("token");
  if (key) await revoke(key);
  return new Response(null, { status: 200 });
}
