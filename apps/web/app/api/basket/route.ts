import { readOps } from "@muli/core";
import { sessionAccount } from "../../../lib/access.ts";
import { updateBasket } from "../../../lib/basket.ts";

const noStore = { headers: { "Cache-Control": "no-store" } };

export async function GET() {
  const account = await sessionAccount();
  if (!account) return Response.json({ error: "signed out" }, { status: 401 });
  return Response.json(await updateBasket(account, []), noStore);
}

export async function POST(req: Request) {
  const account = await sessionAccount();
  if (!account) return Response.json({ error: "signed out" }, { status: 401 });
  const ops = readOps((await req.json().catch(() => null))?.ops);
  if (!ops) return Response.json({ error: "bad request" }, { status: 400 });
  return Response.json(await updateBasket(account, ops), noStore);
}
