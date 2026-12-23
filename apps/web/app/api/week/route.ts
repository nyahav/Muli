import { MAX_SERVINGS, findDish } from "@muli/core";
import { sessionAccount } from "../../../lib/access.ts";
import { savedRecipes, withAccount } from "../../../lib/recipes.ts";
import { fillWeek, listPlan, readPlan, setDay, setHave, setRecipe, setServings, suggest, suggestAgain, weekPage } from "../../../lib/week.ts";

const noStore = { headers: { "Cache-Control": "no-store" } };
const signedOut = () => Response.json({ error: "signed out" }, { status: 401 });
const bad = () => Response.json({ error: "bad request" }, { status: 400 });

export async function GET() {
  const account = await sessionAccount();
  if (!account) return signedOut();
  return Response.json(await withAccount(account, (db) => weekPage(db, account)), noStore);
}

export async function POST(req: Request) {
  const account = await sessionAccount();
  if (!account) return signedOut();
  const body = await req.json().catch(() => null);
  const text = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 500;
  return withAccount(account, async (db) => {
    // Only days in the coming week can change.
    const day = (await readPlan(db, account)).find((d) => d.date === body?.date);
    switch (body?.type) {
      case "fill": await fillWeek(db, account, 4); break;
      case "again": await suggestAgain(db, account); break;
      case "suggest": if (!day) return bad(); await suggest(db, account, [day.date]); break;
      case "clear": if (!day) return bad(); await setDay(db, account, day.date, null); break;
      case "set": {
        const recipe = text(body.name) && findDish(body.name, (await savedRecipes(db, account)).map((s) => s.recipe));
        if (!day || !recipe) return bad();
        await setRecipe(db, account, day.date, recipe);
        break;
      }
      case "servings":
        if (!day || !Number.isInteger(body.servings) || body.servings < 1 || body.servings > MAX_SERVINGS) return bad();
        await setServings(db, account, body.servings, day.date);
        break;
      case "have": if (!text(body.key) || typeof body.have !== "boolean") return bad(); await setHave(db, account, [body.key], body.have); break;
      case "list": await listPlan(db, account); break;
      default: return bad();
    }
    return Response.json(await weekPage(db, account), noStore);
  });
}
