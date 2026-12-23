import type { NextRequest } from "next/server";
import { sessionAccount } from "../../../lib/access.ts";
import { pool } from "../../../lib/db.ts";
import { HOME_BRANCH } from "../../../lib/muli.ts";
import { pricesAsOf, searchPrices } from "../../../lib/prices.ts";

export async function GET(req: NextRequest) {
  if (!(await sessionAccount())) return Response.json({ error: "signed out" }, { status: 401 });
  const q = (req.nextUrl.searchParams.get("q") ?? "").slice(0, 100);
  const [hits, asOf] = await Promise.all([searchPrices(pool, HOME_BRANCH, q), pricesAsOf(pool)]);
  return Response.json({ hits, asOf });
}
