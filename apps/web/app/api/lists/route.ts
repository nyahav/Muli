import { listName, MAX_MEMBERS, normalize, PRIVATE } from "@muli/core";
import { sessionAccount } from "../../../lib/access.ts";
import { createList, deleteList, hasRoom, leaveList, lockChat, members, renameList, setLimit } from "../../../lib/lists.ts";
import { withAccount } from "../../../lib/recipes.ts";

const no = (error: string, status: number) => Response.json({ error }, { status });

/** Making, naming, leaving and deleting shared lists from the page. Invitations start in WhatsApp. */
export async function POST(req: Request) {
  const accountId = await sessionAccount();
  if (!accountId) return no("signed out", 401);
  const body = await req.json().catch(() => null);
  return withAccount(accountId, async (db) => {
    const userId = (await db.query("select id from users where account_id = $1", [accountId])).rows[0]?.id;
    if (!userId) return no("signed out", 401);
    const lists = await lockChat(db, { accountId, userId });
    const name = listName(body?.name), list = lists.find((l) => l.id === body?.list);
    const taken = (n: string) => [PRIVATE, ...lists.filter((l) => l !== list).map((l) => l.name)].some((x) => normalize(x) === normalize(n));
    const limit = body?.limit === null || (Number.isInteger(body?.limit) && body.limit > 0 && body.limit <= MAX_MEMBERS) ? body.limit as number | null : undefined;
    if (body?.type === "create") {
      if (!name) return no("bad request", 400);
      if (taken(name)) return no("taken", 409);
      if (!hasRoom(lists)) return no("full", 409);
      const { id } = await createList(db, userId, name);
      if (limit !== undefined) await setLimit(db, id, limit);
      return Response.json({ id });
    }
    if (!list) return no("gone", 404);
    if (body.type === "leave") { await leaveList(db, list, userId); return Response.json({ ok: true }); }
    if (!list.mine) return no("not yours", 403);
    switch (body.type) {
      case "rename":
        if (!name) return no("bad request", 400);
        if (taken(name)) return no("taken", 409);
        await renameList(db, list, name);
        break;
      case "limit":
        if (limit === undefined) return no("bad request", 400);
        await setLimit(db, list.id, limit);
        break;
      case "delete": await deleteList(db, list); break;
      case "remove": {
        const out = (await members(db, list.id)).slice(1).find((m) => m.id === body.user);
        if (!out) return no("gone", 404);
        await leaveList(db, list, out.id, true);
        break;
      }
      default: return no("bad request", 400);
    }
    return Response.json({ ok: true });
  });
}
