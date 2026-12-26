import { sessionAccount } from "../../../lib/access.ts";
import { type HistoryChange, changeHistory, historyPage } from "../../../lib/history.ts";
import { withAccount } from "../../../lib/recipes.ts";

const signedOut = () => Response.json({ error: "signed out" }, { status: 401 });
const fresh = { headers: { "Cache-Control": "no-store" } };

export async function GET() {
  const account = await sessionAccount();
  return account ? Response.json(await withAccount(account, (db) => historyPage(db, account)), fresh) : signedOut();
}

const isKey = (x: unknown): x is string => typeof x === "string" && x.length > 0 && x.length <= 200;
function readChange(b: any): HistoryChange | undefined {
  if (b?.type === "add" && Array.isArray(b.keys) && b.keys.length <= 300 && b.keys.every(isKey)) return { type: "add", keys: b.keys };
  if (b?.type === "hide" && isKey(b.key) && typeof b.on === "boolean") return { type: "hide", key: b.key, on: b.on };
  if (b?.type === "delete" && typeof b.id === "string" && /^\d{1,18}$/.test(b.id)) return { type: "delete", id: b.id };
  return undefined;
}

export async function POST(req: Request) {
  const account = await sessionAccount();
  if (!account) return signedOut();
  const change = readChange(await req.json().catch(() => null));
  if (!change) return Response.json({ error: "bad request" }, { status: 400 });
  return Response.json(await withAccount(account, async (db) => { await changeHistory(db, account, change); return historyPage(db, account); }), fresh);
}
