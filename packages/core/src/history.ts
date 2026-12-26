import { aisleOf } from "./aisles.ts";
import { findExact, normalize } from "./catalog.ts";
import { RULES } from "./rules.ts";

// From what was bought to what is usually bought.

/** Shopping trips before Muli says what is usual. With fewer, everything looks usual. */
export const TRIPS_NEEDED = 3;
const DAY = 86_400_000;

export interface Grocery { key: string; name: string; department: string; /** No everyday word for it, so it is this exact product. */ own: boolean }

const NOT_GROCERIES = /^(שקית|שקיות) (גופיה|קני|נשיאה|יוחננוף)|^(פיקדון|פקדון|דמי משלוח|משלוח|קופון|שובר|עיגול לטובה)/;

/** Names whose first word means something else. A missing name is a product of its own. */
const TRICKY: [RegExp, string?][] = [
  [/^עגבניות (מקולפות|חתוכות|שלמות|פולפה|קצוצות)/, "עגבניות מרוסקות"], [/^בזיל( |\/|$)/, "בזיליקום"],
  [/^מרכך.*(שיער|כיף|פינוק|דאב|קוקוס|קרטין|הוואי)/, "מרכך שיער"], [/^קמח (שקדים|קוקוס|אורז|חומוס)/],
];

/** "קוטג תנובה גביע 250" is "קוטג". Undefined for a carrier bag or a deposit. */
export function groceryOf(storeName: string): Grocery | undefined {
  const text = normalize(storeName.replace(/\*?מבצע\*?/g, " ").replace(/[()]/g, " ")).replace(/^(חצי|רבע) /, "");
  if (text.length < 2 || NOT_GROCERIES.test(text)) return undefined;
  const words = text.split(" ");
  let known: ReturnType<typeof findExact>;
  for (let n = words.length; n && !known; n--) known = findExact(words.slice(0, n).join(" "));
  const tricky = TRICKY.find(([p]) => p.test(text));
  if (tricky) known = tricky[1] ? findExact(tricky[1]) : undefined;
  const rule = known && RULES[known.name];
  const fits = (r?: { match: RegExp; not?: RegExp }) => !!r && r.match.test(text) && !r.not?.test(text);
  if (!tricky && !fits(rule)) {
    // "מלפפון בחומץ" starts like a cucumber, but the pickles' own rule knows better.
    const better = Object.keys(RULES).filter((name) => fits(RULES[name])).sort((a, b) => b.length - a.length)[0];
    if (better) known = findExact(better);
    else if (rule?.not?.test(text)) known = undefined;
  }
  if (known) return { key: known.name, name: known.name, department: known.department, own: false };
  let name = storeName.trim().length >= 19 ? text.replace(/[ -]+\S$/, "") : text; // the till cuts at 20 letters, in the middle of a word
  for (let before = ""; before !== name;) { before = name; name = name.replace(/ (במשקל|מקוצב|\d+([.,]\d+)?%?|\d+([.,]\d+)? ?(גרם|גר|ג|קג|מל|ליטר|לי|ל|יח))$/, ""); }
  return { key: name, name, department: aisleOf(name), own: true };
}

export interface Bought extends Grocery { quantity: number; unit: "unit" | "kg"; /** Really measured at the till, and not just ticked on a list. */ measured: boolean; code?: string }
export interface Trip { /** YYYY-MM-DD in Israel. */ date: string; items: Bought[] }
export interface Regular extends Grocery {
  /** In how many trips. */ times: number; last: string; /** Days between buying it, once that is known. */ every?: number;
  /** Probably running out. */ due: boolean; quantity: number; unit: "unit" | "kg"; /** The exact product, when it is nearly always the same one. */ code?: string;
}

const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const middle = (list: number[]) => { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };

/** A receipt, and the list ticked in the same shop, are one trip. So is whatever was forgotten and bought the next day. */
function joinTrips(trips: Trip[]): Trip[] {
  const out: Trip[] = [];
  for (const t of [...trips].filter((t) => t.items.length).sort((a, b) => a.date.localeCompare(b.date))) {
    const open = out.at(-1);
    if (open && days(open.date, t.date) <= 1) open.items.push(...t.items);
    else out.push({ date: t.date, items: [...t.items] });
  }
  return out;
}

/** What this household usually buys, what is probably running out first. Empty until there are enough trips. */
export function regularsOf(all: Trip[], today: string): { trips: number; regulars: Regular[] } {
  const trips = joinTrips(all);
  if (trips.length < TRIPS_NEEDED) return { trips: trips.length, regulars: [] };
  const seen = new Map<string, { date: string; items: Bought[] }[]>();
  for (const t of trips)
    for (const [key, items] of Map.groupBy(t.items, (i) => i.key)) seen.set(key, [...(seen.get(key) ?? []), { date: t.date, items }]);
  const regulars: (Regular & { late: number })[] = [];
  for (const [key, buys] of seen) {
    const times = buys.length;
    if (times < TRIPS_NEEDED && (times < 2 || times / trips.length < 0.5)) continue;
    const last = buys.at(-1)!, since = days(last.date, today);
    const every = times >= TRIPS_NEEDED ? middle(buys.slice(1).map((b, i) => days(buys[i]!.date, b.date))) : undefined;
    if (every && since > Math.max(45, every * 3)) continue; // they stopped, or it is out of season
    const measured = buys.map((b) => b.items.filter((i) => i.measured)).filter((b) => b.length);
    const unit = measured.at(-1)?.[0]!.unit ?? "unit";
    const amounts = measured.map((b) => b.filter((i) => i.unit === unit).reduce((sum, i) => sum + i.quantity, 0)).filter((n) => n > 0);
    const usual = amounts.length ? middle(amounts) : 1;
    const codes = buys.map((b) => new Set(b.items.flatMap((i) => i.code ?? []))), flat = codes.flatMap((c) => [...c]);
    const code = [...new Set(flat)].map((c) => ({ c, n: flat.filter((x) => x === c).length })).sort((a, b) => b.n - a.n)[0];
    const { name, department, own } = last.items[0]!;
    const late = every ? since / every : 0;
    regulars.push({
      key, name, department, own, times, last: last.date, ...(every && { every: Math.round(every) }), due: late >= 0.9, late,
      quantity: unit === "kg" ? Math.max(0.5, Math.round(usual * 2) / 2) : Math.max(1, Math.round(usual)), unit,
      ...(code && (own || (code.n >= 2 && code.n / codes.filter((c) => c.size).length >= 0.6)) && { code: code.c }),
    });
  }
  regulars.sort((a, b) => Number(b.due) - Number(a.due) || b.times - a.times || b.late - a.late || a.name.localeCompare(b.name, "he"));
  return { trips: trips.length, regulars: regulars.map(({ late: _, ...r }) => r) };
}

/** Bought too recently to suggest again. */
export const tooSoon = (r: Regular) => r.every !== undefined && !r.due;

/** "בערך כל שבועיים" */
export function howOften(every: number): string {
  if (every < 5) return `בערך כל ${every === 1 ? "יום" : every === 2 ? "יומיים" : `${every} ימים`}`;
  if (every >= 26) { const m = Math.round(every / 30); return `בערך כל ${m <= 1 ? "חודש" : m === 2 ? "חודשיים" : `${m} חודשים`}`; }
  const w = Math.round(every / 7) || 1;
  return `בערך כל ${w === 1 ? "שבוע" : w === 2 ? "שבועיים" : `${w} שבועות`}`;
}

export interface Month { /** YYYY-MM */ month: string; total: number; count: number }
/** Spending by month, newest first. The average leaves out this month, which isn't over, and needs two others. */
export function spending(receipts: { date: string; total: number }[], today: string): { months: Month[]; average?: number } {
  const months = [...Map.groupBy(receipts, (r) => r.date.slice(0, 7))]
    .map(([month, list]) => ({ month, total: Math.round(list.reduce((s, r) => s + r.total * 100, 0)) / 100, count: list.length }))
    .sort((a, b) => b.month.localeCompare(a.month));
  const over = months.filter((m) => m.month < today.slice(0, 7));
  return { months, ...(over.length >= 2 && { average: Math.round(over.reduce((s, m) => s + m.total, 0) / over.length) }) };
}
