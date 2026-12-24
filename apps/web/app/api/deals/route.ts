import { DEPARTMENTS } from "@muli/core";
import type { NextRequest } from "next/server";
import { sessionAccount } from "../../../lib/access.ts";
import { pool } from "../../../lib/db.ts";
import { addDeal, dealsPage } from "../../../lib/deals.ts";
import { withAccount } from "../../../lib/recipes.ts";

const signedOut = () => Response.json({ error: "signed out" }, { status: 401 });

export async function GET(req: NextRequest) {
  const account = await sessionAccount();
  if (!account) return signedOut();
  const get = (key: string) => req.nextUrl.searchParams.get(key)?.trim().slice(0, 100) || undefined;
  const department = get("department");
  if (department && !DEPARTMENTS.includes(department)) return Response.json({ error: "bad request" }, { status: 400 });
  return Response.json(await dealsPage(pool, account, { department, words: get("q") }), { headers: { "Cache-Control": "no-store" } });
}

/** Adds one product from a deal to the list. */
export async function POST(req: Request) {
  const account = await sessionAccount();
  if (!account) return signedOut();
  const id = (await req.json().catch(() => null))?.productId;
  if (typeof id !== "string" || !/^\d{1,18}$/.test(id)) return Response.json({ error: "bad request" }, { status: 400 });
  const name = await withAccount(account, (db) => addDeal(db, account, id));
  return name ? Response.json({ name }) : Response.json({ error: "gone" }, { status: 404 });
}
