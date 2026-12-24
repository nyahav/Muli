import { type Db, pool } from "./db.ts";
import { HOME_BRANCH } from "./prices.ts";

/** Where a person shops. "name" is ready for a sentence: "ברמי לוי תלפיות". */
export interface Shop { id: string; chain: string; name: string }
export interface Branch { id: string; name: string; /** Street and city, when we know them. */ place: string }

const LABEL = "case when b.name like c.name || '%' then b.name else c.name || ' ' || b.name end";

/** Their own choice, or the first branch Muli ever knew. */
export async function shopOf(db: Db, accountId: string): Promise<Shop> {
  const { rows } = await db.query<Shop>(
    `select b.id, b.chain_id as chain, ${LABEL} as name from accounts a
     join branches b on b.id = coalesce(a.home_branch_id, $2) join chains c on c.id = b.chain_id where a.id = $1`, [accountId, HOME_BRANCH]);
  return rows[0] ?? { id: HOME_BRANCH, chain: HOME_BRANCH.split("-")[0]!, name: "יוחננוף אור יהודה" }; // before the first price file
}

const FRESH_MS = 10 * 60_000, SUPERMARKET = 2000; // fewer products than this is a fruit shop or a pickup point
let kept: { at: number; chains: Promise<{ name: string; branches: Branch[] }[]> } | undefined;

/** Every branch with prices, by chain. Only a cache. */
export function allShops(): Promise<{ name: string; branches: Branch[] }[]> {
  if (kept && Date.now() - kept.at < FRESH_MS) return kept.chains;
  const chains = pool.query<Branch & { chain: string }>(
    `select b.id, b.name, concat_ws(', ', nullif(b.address, ''), case when b.name <> b.city and b.address !~ b.city then b.city end) as place, c.name as chain
     from branches b join chains c on c.id = b.chain_id
     where b.name !~ 'פיק ?אפ' and (select count(*) from (select 1 from prices p where p.branch_id = b.id limit ${SUPERMARKET}) enough) = ${SUPERMARKET}`)
    .then(({ rows }) => {
      const byName = Map.groupBy(rows, (r) => r.chain);
      return [...byName].map(([name, branches]) => ({ name, branches: branches.map(({ chain: _, ...b }) => b).sort((a, b) => a.name.localeCompare(b.name, "he")) })).sort((a, b) => a.name.localeCompare(b.name, "he"));
    });
  kept = { at: Date.now(), chains };
  chains.catch(() => { kept = undefined; });
  return chains;
}

/** False when there is no such branch, or it has no prices. */
export async function chooseShop(accountId: string, branch: string): Promise<boolean> {
  if (!(await allShops()).some((c) => c.branches.some((b) => b.id === branch))) return false;
  await pool.query("update accounts set home_branch_id = $2 where id = $1", [accountId, branch]);
  return true;
}
