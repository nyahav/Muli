import { browseShelf, options } from "@muli/core";
import type { NextRequest } from "next/server";
import { sessionAccount } from "../../../lib/access.ts";
import { pool } from "../../../lib/db.ts";
import { HOME_BRANCH, loadShelf, pricesAsOf } from "../../../lib/prices.ts";

export async function GET(req: NextRequest) {
  if (!(await sessionAccount())) return Response.json({ error: "signed out" }, { status: 401 });
  const q = (req.nextUrl.searchParams.get("q") ?? "").slice(0, 100);
  const [shelf, asOf] = await Promise.all([loadShelf(HOME_BRANCH), pricesAsOf(pool)]);
  // The search box shows everything with the word. An item on the list needs only its likely products.
  if (req.nextUrl.searchParams.has("all")) return Response.json({ ...browseShelf(shelf, q, 40), asOf });
  return Response.json({ products: options(shelf, q, 12), asOf });
}
