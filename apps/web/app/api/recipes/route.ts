import { type Dish, MAX_SERVINGS, readRecipe } from "@muli/core";
import { sessionAccount } from "../../../lib/access.ts";
import { addDish, deleteRecipe, dishCost, recipesPage, saveRecipe, takeOff, withAccount } from "../../../lib/recipes.ts";

const noStore = { headers: { "Cache-Control": "no-store" } };
const signedOut = () => Response.json({ error: "signed out" }, { status: 401 });
const bad = () => Response.json({ error: "bad request" }, { status: 400 });

export async function GET() {
  const account = await sessionAccount();
  if (!account) return signedOut();
  return Response.json(await withAccount(account, (db) => recipesPage(db, account)), noStore);
}

export async function POST(req: Request) {
  const account = await sessionAccount();
  if (!account) return signedOut();
  const body = await req.json().catch(() => null);
  const id = typeof body?.id === "string" && /^\d{1,18}$/.test(body.id) ? (body.id as string) : undefined;
  const recipe = readRecipe(body?.recipe);
  const dish = recipe && readDish(recipe, body);

  return withAccount(account, async (db) => {
    switch (body?.type) {
      case "cost": return dish ? Response.json({ total: await dishCost(db, account, [dish]) }, noStore) : bad();
      case "add": if (!dish) return bad(); await addDish(db, account, dish); break;
      case "save": if (!recipe) return bad(); await saveRecipe(db, account, recipe, id); break;
      case "delete": if (!id) return bad(); await deleteRecipe(db, account, id); break;
      case "takeOff": if (!id) return bad(); await takeOff(db, account, id); break;
      default: return bad();
    }
    return Response.json(await recipesPage(db, account), noStore);
  });
}

function readDish(recipe: Dish["recipe"], body: { servings?: unknown; have?: unknown }): Dish | undefined {
  const { servings, have } = body;
  if (typeof servings !== "number" || !Number.isInteger(servings) || servings < 1 || servings > MAX_SERVINGS) return undefined;
  if (!Array.isArray(have) || have.length > 100 || !have.every((k) => typeof k === "string")) return undefined;
  return { recipe, servings, have };
}
