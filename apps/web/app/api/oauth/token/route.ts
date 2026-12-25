import { trade } from "../../../../lib/agents.ts";

const answer = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** The key has no end date: the person ends it in the settings, and it ends by itself when nobody uses it. */
export async function POST(req: Request) {
  const form = new URLSearchParams((await req.text()).slice(0, 20_000));
  if (form.get("grant_type") !== "authorization_code") return answer({ error: "unsupported_grant_type" }, 400);
  const got = await trade(form);
  return got ? answer({ access_token: got.key, token_type: "Bearer", scope: got.canWrite ? "read write" : "read" }) : answer({ error: "invalid_grant" }, 400);
}
