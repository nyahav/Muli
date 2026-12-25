import { sessionAccount } from "../../../lib/access.ts";
import { agentsOf } from "../../../lib/agents.ts";
import { pool } from "../../../lib/db.ts";
import { allShops, chooseShop, shopOf } from "../../../lib/shops.ts";

const signedOut = () => Response.json({ error: "signed out" }, { status: 401 });

export async function GET() {
  const account = await sessionAccount();
  if (!account) return signedOut();
  const [shop, chains, agents] = await Promise.all([shopOf(pool, account), allShops(), agentsOf(pool, account)]);
  return Response.json({ shop, chains, agents }, { headers: { "Cache-Control": "no-store" } });
}

/** Chooses the branch whose prices this person sees. */
export async function POST(req: Request) {
  const account = await sessionAccount();
  if (!account) return signedOut();
  const branch = (await req.json().catch(() => null))?.branch;
  if (typeof branch !== "string" || !/^\d{13}-\d{1,5}$/.test(branch)) return Response.json({ error: "bad request" }, { status: 400 });
  return (await chooseShop(account, branch)) ? Response.json({ shop: await shopOf(pool, account) }) : Response.json({ error: "gone" }, { status: 404 });
}
