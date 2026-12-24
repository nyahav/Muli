// Add a branch to check another one: npm run check:products 7290058140886-001
// Shows which product Muli would pick for every everyday item, so a person can check. Run: npm run check:products
import { ITEM_NAMES, formatSize, matchProduct, options, priceNow } from "@muli/core";
import { pool } from "../apps/web/lib/db.ts";
import { HOME_BRANCH, loadShelf } from "../apps/web/lib/prices.ts";

const started = Date.now();
const shelf = await loadShelf(process.argv[2] ?? HOME_BRANCH);
const loaded = Date.now();
const count = { ready: 0, ask: 0, none: 0 };
for (const name of ITEM_NAMES) {
  const { match, product } = matchProduct(shelf, name);
  count[match]++;
  const shown = product ? [product] : options(shelf, name, 3);
  console.log(`${match.padEnd(5)} ${name} => ${shown.map((p) => `${p.name} ${formatSize(p)} ${priceNow(p)}`).join(" ; ")}`);
}
console.log(count, `loaded ${shelf.length} in ${loaded - started} ms, matched in ${Date.now() - loaded} ms`);
await pool.end();
