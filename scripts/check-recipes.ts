// Shows what each of Muli's own dishes would cost, so a person can check. Run: npm run check:recipes
import { IDEAS, basketTotal, formatItem, likelyAtHome, matchProduct, planDish, shoppingFor } from "@muli/core";
import { pool } from "../apps/web/lib/db.ts";
import { HOME_BRANCH, loadShelf } from "../apps/web/lib/prices.ts";

const shelf = await loadShelf(process.argv[2] ?? HOME_BRANCH);
for (const { recipe } of IDEAS) {
  const items = shoppingFor([planDish(recipe)]);
  const t = basketTotal(items.map((i) => ({ ...i, ...matchProduct(shelf, i.name) })));
  console.log(`\n${recipe.name} ל-${recipe.servings}: ${t.total} ₪${t.ask.length ? `, לבחור: ${t.ask.join(", ")}` : ""}${t.missing.length ? `, חסר: ${t.missing.join(", ")}` : ""}`);
  console.log(`  ${items.map((i) => formatItem(i).slice(2)).join(" · ")}\n  בבית: ${likelyAtHome(recipe).join(", ")}`);
}
await pool.end();
