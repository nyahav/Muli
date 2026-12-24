import { findDepartment, findExact, normalize } from "./catalog.ts";
import { shownQuantity } from "./format.ts";
import type { Unit } from "./parse.ts";
import { RULES, type Rule, WIDER } from "./rules.ts";

/** Something on the shelf at one branch. */
export interface Product {
  id: string;
  name: string;
  /** For one package, or for one kilo when sold by weight. */
  price: number;
  weighted: boolean;
  /** Package contents. Kilos and litres are stored as g and ml. */
  size?: { amount: number; of: "g" | "ml" | "m" };
  /** "qty" of them for "total". A plain sale price has qty 1. */
  /** By weight, "qty" is the kilos it starts from. "limit" is how many times it counts in one purchase. */
  promo?: { qty: number; total: number; limit?: number };
}
/** A product with what we need to search it. "sold" is a timestamp in milliseconds. */
export interface Listed extends Product { search: string; sold: number }

/** ready: priced. ask: the household has to choose. none: not found at this branch. */
export type Match = "ready" | "ask" | "none";
export interface Need { name: string; quantity: number; unit: Unit }

const WEEK = 7 * 86_400_000;
const CLOSE_PRICES = 1.15;

export const priceNow = (p: Product) => (p.promo?.qty === 1 ? p.promo.total : p.price);
const perAmount = (p: Product) => priceNow(p) / (p.weighted ? 1000 : (p.size?.amount ?? 1));
const plain = ({ search: _, sold: __, ...product }: Listed): Product => product;

/** Everything that fits the words, best first, and whether the first one can be used without asking. */
function find(shelf: Listed[], words: string): { fits: Listed[]; sure: boolean } {
  const known = findExact(words)?.name ?? "";
  const by = (rule: Rule) => shelf.filter((p) => rule.match.test(p.search) && !rule.not?.test(p.search)
    && (!rule.size || (!!p.size && !p.weighted && p.size.amount >= rule.size[0] && p.size.amount <= rule.size[1])));
  let rule = RULES[known];
  if (rule) {
    let fits = by(rule);
    for (const wider of WIDER[known] ?? []) if (!fits.length) fits = by(rule = wider);
    const { ask } = rule;
    const newest = shelf.reduce((t, p) => Math.max(t, p.sold), 0);
    const recent = fits.filter((p) => p.sold > newest - WEEK);
    const pool = recent.length ? recent : fits;
    // Without the contents of every package there is no price per gram to compare.
    const cheap = pool.every((p) => p.weighted || p.size) ? perAmount : priceNow;
    return { fits: ask ? pool.sort((a, b) => b.sold - a.sold) : pool.sort((a, b) => cheap(a) - cheap(b) || Number(a.id) - Number(b.id)), sure: !ask };
  }
  const fits = search(shelf, words);
  const prices = fits.slice(0, 5).map(priceNow);
  return { fits, sure: prices.length > 0 && Math.max(...prices) <= Math.min(...prices) * CLOSE_PRICES };
}

/** Free search: every word must appear, and the first one as a whole word, so "חלב" doesn't find "חלבה". */
function search(shelf: Listed[], words: string): Listed[] {
  const asked = normalize(words).split(" ").filter(Boolean);
  if (!asked.length) return [];
  const stems = asked.map((w) => (w.length > 4 ? w.replace(/(יות|ייה|ים|ות|יה)$/, "") : w));
  const first = stems[0]!.replace(/[^\p{L}\p{N}]/gu, "\\$&");
  const whole = new RegExp(`(^| )${first}${stems[0] === asked[0] ? "" : "(יות|ייה|ים|ות|יה)?"}( |$)`, "u");
  const byWeight = ["ירקות ופירות", "בשר, עוף ודגים"].includes(findDepartment(words) ?? "");
  const rank = (p: Listed) => (p.search.search(whole) === 0 ? 2 : 0) + (byWeight && p.weighted ? 1 : 0);
  return shelf.filter((p) => whole.test(p.search) && stems.every((w) => p.search.includes(w)))
    .sort((a, b) => rank(b) - rank(a) || b.sold - a.sold);
}

/** Products to choose from, without repeats. */
export function options(shelf: Listed[], words: string, limit: number): Product[] {
  const seen = new Set<string>();
  const { fits } = find(shelf, words);
  // After the best fits, show what else carries the name, such as other sizes.
  return [...fits, ...(RULES[findExact(words)?.name ?? ""] ? search(shelf, words) : [])]
    .filter((p) => { const k = `${p.search} ${priceNow(p)}`; return !seen.has(k) && seen.add(k); })
    .slice(0, limit).map(plain);
}

/** For the search box: the usual product first, then everything that carries the words, even while typing. */
export function browseShelf(shelf: Listed[], words: string, limit: number): { products: Product[]; count: number } {
  const asked = normalize(words).split(" ").filter(Boolean);
  if (!asked.length) return { products: [], count: 0 };
  const starts = shelf.filter((p) => asked.every((w) => ` ${p.search}`.includes(` ${w}`))).sort((a, b) => b.sold - a.sold);
  const seen = new Set<string>();
  // "חלב קוקוס" means those words, before the coconut cream a recipe would settle for.
  const all = [...(asked.length > 1 ? starts : []), ...find(shelf, words).fits, ...search(shelf, words), ...starts].filter((p) => { const k = `${p.search} ${priceNow(p)}`; return !seen.has(k) && seen.add(k); });
  return { products: all.slice(0, limit).map(plain), count: all.length };
}

export function matchProduct(shelf: Listed[], words: string, chosenId?: string): { match: Match; product?: Product } {
  const chosen = chosenId && shelf.find((p) => p.id === chosenId);
  if (chosen) return { match: "ready", product: plain(chosen) };
  const { fits, sure } = find(shelf, words);
  if (!fits.length) return { match: "none" }; // fruit out of season, for example
  return sure ? { match: "ready", product: plain(fits[0]!) } : { match: "ask" };
}

/** A deal such as "2 kg for 130" sets the price per kilo once there is enough. */
const perKilo = (p: Product, kilos: number) => (p.promo && p.promo.qty !== 1 && kilos >= p.promo.qty ? p.promo.total / p.promo.qty : priceNow(p));

/** The name often says it, as in "ביצים 18 יח". */
const piecesIn = (p: Product, usual: number) => { const said = Number(p.name.match(/(?:^|\D)(\d{1,2}) ?יח/)?.[1]); return said > 1 ? said : usual; };

/** What this much of the product costs. "about" means we had to assume a weight. */
export function cost(need: Need, p: Product): { total: number; about: boolean; packs?: number } {
  const { unit } = need;
  const q = unit === "piece" ? shownQuantity(need) : need.quantity;
  const grams = unit === "kg" ? q * 1000 : unit === "g" ? q : undefined;
  const millilitres = unit === "l" ? q * 1000 : unit === "ml" ? q : undefined;
  const round = (n: number) => Math.round(n * 100) / 100;
  const rule = RULES[findExact(need.name)?.name ?? ""];

  if (p.weighted) {
    if (grams !== undefined) return { total: round((grams / 1000) * perKilo(p, grams / 1000)), about: false };
    // "עגבניות" with no number means about a kilo, but "אבטיח" means one watermelon.
    const each = rule?.kg;
    const some = ["ירקות ופירות", "בשר, עוף ודגים"].includes(findDepartment(need.name) ?? "") ? 1 : 0.2; // cheese, nuts, spices
    const kilos = unit === "piece" ? q * (each ?? 0.2) : unit === "unit" && each && (q > 1 || each >= 0.5) ? q * each : q * some;
    return { total: round(kilos * perKilo(p, kilos)), about: true };
  }
  const wanted = p.size?.of === "g" ? grams : p.size?.of === "ml" ? millilitres : undefined;
  let packs = Math.max(1, Math.ceil(q));
  if (wanted !== undefined) packs = Math.max(1, Math.ceil(wanted / p.size!.amount - 0.02)); // 2% slack: 975 g counts as a kilo
  else if (grams !== undefined || millilitres !== undefined) packs = 1;
  else if (rule?.pieces && (unit === "piece" || (unit === "unit" && q >= 6))) packs = Math.ceil(q / piecesIn(p, rule.pieces));
  const deals = p.promo ? Math.min(Math.floor(packs / p.promo.qty), p.promo.limit ?? Infinity) : 0;
  const total = p.promo ? deals * p.promo.total + (packs - deals * p.promo.qty) * p.price : packs * p.price;
  return { total: round(total), packs, about: wanted === undefined && (grams !== undefined || millilitres !== undefined) };
}

export interface Priced extends Need { optional: boolean; match?: Match; product?: Product; supplier?: string }
export interface Total {
  total: number; about: boolean; priced: number; counted: number; ask: string[]; missing: string[];
  /** Suppliers whose items are not in the sum, because these are supermarket prices. */
  elsewhere: string[];
}

/** What the sum doesn't cover, in words: "מוצרלה, מה שקונים בירקן". */
export const leftOut = (t: Total): string[] => [...t.ask, ...t.missing, ...t.elsewhere.map((s) => `מה שקונים ב${s}`)];

/** Adds up the basket. "אם יש" items don't count. */
export function basketTotal(items: Priced[]): Total {
  const counted = items.filter((i) => !i.optional && !i.supplier);
  const costs = counted.filter((i) => i.product).map((i) => cost(i, i.product!));
  return {
    total: Math.round(costs.reduce((sum, c) => sum + c.total * 100, 0)) / 100,
    about: costs.some((c) => c.about),
    priced: costs.length,
    counted: counted.length,
    ask: counted.filter((i) => i.match === "ask").map((i) => i.name),
    missing: counted.filter((i) => i.match === "none").map((i) => i.name),
    elsewhere: [...new Set(items.flatMap((i) => i.supplier ?? []))],
  };
}

export function formatSize({ size, weighted }: Product): string {
  if (weighted) return "לק״ג";
  if (!size) return "";
  const { amount, of } = size;
  if (of === "m") return "";
  const big = amount >= 1000;
  const n = Math.round((big ? amount / 1000 : amount) * 100) / 100;
  return `${n} ${of === "g" ? (big ? "ק״ג" : "גרם") : big ? "ליטר" : "מ״ל"}`;
}
