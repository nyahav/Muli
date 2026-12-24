import { browseShelf, options } from "@muli/core";
import type { NextRequest } from "next/server";
import { sessionAccount } from "../../../lib/access.ts";
import { pool } from "../../../lib/db.ts";
import { loadShelf, pricesAsOf } from "../../../lib/prices.ts";
import { shopOf } from "../../../lib/shops.ts";

export async function GET(req: NextRequest) {
  const account = await sessionAccount();
  if (!account) return Response.json({ error: "signed out" }, { status: 401 });
  const q = (req.nextUrl.searchParams.get("q") ?? "").slice(0, 100);
  const { id } = await shopOf(pool, account);
  const [shelf, asOf] = await Promise.all([loadShelf(id), pricesAsOf(pool, id)]);
  // The search box shows everything with the word. An item on the list needs only its likely products.
  if (req.nextUrl.searchParams.has("all")) return Response.json({ ...browseShelf(shelf, q, 40), asOf });
  return Response.json({ products: options(shelf, q, 12), asOf });
}
