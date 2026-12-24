import { readOps } from "@muli/core";
import type { NextRequest } from "next/server";
import { sessionAccount } from "../../../lib/access.ts";
import { updateBasket } from "../../../lib/basket.ts";

/** The private list, or a shared one with "?list=". Being on it is checked every time. */
async function answer(req: NextRequest, ops: Parameters<typeof updateBasket>[1] | undefined) {
  const account = await sessionAccount();
  if (!account) return Response.json({ error: "signed out" }, { status: 401 });
  const list = req.nextUrl.searchParams.get("list") ?? undefined;
  if (!ops || (list && !/^\d{1,18}$/.test(list))) return Response.json({ error: "bad request" }, { status: 400 });
  const basket = await updateBasket(account, ops, list);
  return basket ? Response.json(basket, { headers: { "Cache-Control": "no-store" } }) : Response.json({ error: "gone" }, { status: 404 });
}

export const GET = (req: NextRequest) => answer(req, []);
export const POST = async (req: NextRequest) => answer(req, readOps((await req.json().catch(() => null))?.ops));
