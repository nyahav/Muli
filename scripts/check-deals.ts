// Shows today's deals by department, so a person can check them. Run: npm run check:deals
import { DEPARTMENTS, OTHER, promoText } from "@muli/core";
import { pool } from "../apps/web/lib/db.ts";
import { loadDeals } from "../apps/web/lib/deals.ts";
import { HOME_BRANCH } from "../apps/web/lib/prices.ts";

const started = Date.now();
const deals = await loadDeals(process.argv[2]?.match(/^\d+-\d+$/)?.[0] ?? HOME_BRANCH);
const took = Date.now() - started;
const all = process.argv.includes("--all");
for (const d of DEPARTMENTS) {
  const here = deals.filter((x) => x.department === d);
  console.log(`\n## ${d}: ${here.length}`);
  for (const x of here.slice(0, all || d === OTHER ? 999 : 12)) {
    const p = x.products[0]!;
    console.log(`${Math.round(x.off * 100)}% ${x.name} [${p.name}${x.products.length > 1 ? ` +${x.products.length - 1}` : ""}] ${p.price} -> ${p.promo!.qty === 1 ? p.promo!.total : ""} ${promoText(p)} | ${x.ends}${x.isNew ? " NEW" : ""}`);
  }
}
console.log(`\n${deals.length} deals in ${took} ms`);
await pool.end();
