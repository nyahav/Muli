import { normalize } from "./catalog.ts";
import { IDEAS, type Recipe, dishKey, findDish, readServings } from "./recipes.ts";

// A week of dinners: which days, what to suggest, and how people talk about it.

export const DAY_NAMES = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
export interface Day { date: string; weekday: number }
const FRIDAY = 5;
const LATE = 21; // after dinner, the week starts tomorrow

const inIsrael = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });

/** The date in Israel, whatever the server's clock is set to. */
export function israelDate(now: Date, plusDays = 0): { date: string; hour: number } {
  const p = Object.fromEntries(inIsrael.formatToParts(now).map((x) => [x.type, x.value]));
  const day = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) + plusDays));
  return { date: day.toISOString().slice(0, 10), hour: Number(p.hour) };
}

/** Seven days, starting today, or tomorrow when it's late. Every weekday appears once. */
export function weekFrom(now: Date): Day[] {
  const start = israelDate(now).hour >= LATE ? 1 : 0;
  return Array.from({ length: 7 }, (_, i) => {
    const { date } = israelDate(now, start + i);
    return { date, weekday: new Date(`${date}T00:00:00Z`).getUTCDay() };
  });
}

export const shortDate = (date: string) => `${Number(date.slice(8))}.${Number(date.slice(5, 7))}`;

// ---------- Suggesting ----------

/** Dinners from the dish book. Side dishes and cakes are never suggested as a meal. */
export const MEALS: Record<string, string[]> = {
  eggs: ["שקשוקה"],
  pasta: ["פסטה ברוטב עגבניות", "פסטה בולונז", "פסטה ברוטב שמנת פטריות", "לזניה"],
  beef: ["קציצות ברוטב"],
  chicken: ["שניצל", "עוף בתנור", "פרגיות על האש", "מוקפץ", "קארי עוף"],
  fish: ["סלמון בתנור", "דגים מרוקאים"],
  soup: ["מרק עדשים", "מרק ירקות", "מרק כתום", "מרק עוף"],
  veg: ["מג'דרה", "פשטידת תירס", "פשטידת ברוקולי", "פיצה ביתית", "קוסקוס עם ירקות"],
  slow: ["חמין", "צלי בקר", "קובה סלק"],
};
/** Friday gets something festive. The slow ones are only for Friday. */
const FESTIVE = new Set(["חמין", "צלי בקר", "קובה סלק", "דגים מרוקאים", "עוף בתנור", "מרק עוף"].map(dishKey));
const groupOf = new Map(Object.entries(MEALS).flatMap(([g, names]) => names.map((n) => [dishKey(n), g] as const)));

const FILLING = new Set(["פסטה", "אורז", "נודלס", "דפי לזניה", "קוסקוס", "עדשים", "בורגול", "פתיתים", "קינואה", "חומוס יבש", "חומוס בקופסה", "שעועית"]);
const SWEET = new Set(["סוכר", "אבקת סוכר", "שוקולד מריר", "קקאו", "סוכר וניל", "תמצית וניל"]);
/** Is this household recipe a dinner, and not cookies? */
export function isMeal(r: Recipe): boolean {
  if (groupOf.has(dishKey(r.name))) return true;
  if (IDEAS.some((i) => dishKey(i.recipe.name) === dishKey(r.name))) return false;
  const sweet = r.ingredients.some((i) => SWEET.has(i.key) && (i.unit === "cup" || (i.unit === "g" && (i.quantity ?? 0) >= 50)));
  return !sweet && r.ingredients.some((i) => i.department === "בשר, עוף ודגים" || FILLING.has(i.key));
}

/** The same seed always gives the same week, so tests can rely on it. */
function luck(text: string): number {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 2 ** 32;
}

const fresh = (r: Recipe) => r.ingredients.filter((i) => ["ירקות ופירות", "חלב וביצים"].includes(i.department) && !["בצל", "שום"].includes(i.key)).map((i) => i.key);

export interface Suggest {
  week: Day[];
  /** Days that already have a dish. */
  planned: Record<string, Recipe>;
  /** Days to fill. */
  dates: string[];
  own: Recipe[];
  /** Eaten lately, or just turned down. */
  recent?: string[];
  avoid?: string[];
  seed: string;
}

/** Picks varied dinners: no repeats, not the same kind two days running, and preferably sharing vegetables. */
export function suggestDishes({ week, planned, dates, own, recent = [], avoid = [], seed }: Suggest): Record<string, Recipe> {
  const mine = own.filter(isMeal);
  const mineKeys = new Set(mine.map((r) => dishKey(r.name)));
  const pool = [...mine, ...IDEAS.map((i) => i.recipe).filter((r) => groupOf.has(dishKey(r.name)) && !mineKeys.has(dishKey(r.name)))];
  const result: Record<string, Recipe> = {};
  const lately = new Set(recent.map(dishKey)), unwanted = new Set(avoid.map(dishKey));
  const all = { ...planned };
  for (const [index, day] of week.entries()) {
    if (!dates.includes(day.date)) continue;
    delete all[day.date];
    const used = new Set(Object.values(all).map((r) => dishKey(r.name)));
    const near = [week[index - 1], week[index + 1]].map((d) => d && all[d.date]).map((r) => r && groupOf.get(dishKey(r.name)));
    const groups = Object.values(all).map((r) => groupOf.get(dishKey(r.name)));
    const vegetables = new Set(Object.values(all).flatMap(fresh));
    const score = (r: Recipe) => {
      const key = dishKey(r.name), group = groupOf.get(key);
      return 3 * luck(`${seed} ${day.date} ${key}`) + (mineKeys.has(key) ? 1 : 0) - (lately.has(key) ? 4 : 0) - (unwanted.has(key) ? 8 : 0)
        - (group && near.includes(group) ? 3 : 0) - (group ? groups.filter((g) => g === group).length : 0)
        + 0.3 * Math.min(3, fresh(r).filter((k) => vegetables.has(k)).length);
    };
    const fits = pool.filter((r) => {
      const key = dishKey(r.name);
      if (used.has(key)) return false;
      return day.weekday === FRIDAY ? FESTIVE.has(key) || !groupOf.has(key) : groupOf.get(key) !== "slow";
    });
    const best = fits.map((r) => [score(r), r] as const).sort((a, b) => b[0] - a[0])[0]?.[1];
    if (best) { result[day.date] = best; all[day.date] = best; }
  }
  return result;
}

/** Which days to cook on, when the person only said how many. Friday first, then spread out. */
export function daysToFill(week: Day[], planned: string[], count: number): string[] {
  const order = [5, 0, 2, 3, 1, 4, 6];
  const free = order.map((w) => week.find((d) => d.weekday === w)!).filter((d) => !planned.includes(d.date));
  return free.slice(0, Math.max(0, count - planned.length)).map((d) => d.date);
}

// ---------- Reading messages ----------

export type WeekMessage =
  | { type: "plan"; count?: number; servings?: number }
  | { type: "today" | "tomorrow" }
  | { type: "swap" | "clear"; weekday: number }
  | { type: "set"; days: { weekday: number; dish: Recipe | null; asked: string }[]; servings?: number };

const DAY = `(?:ו?(?:ב|ל)?יום |ו?[בל]|ו)?(${DAY_NAMES.join("|")})`;
const PLAN = /^(?:(?:תכנון|תוכנית|תכנית|תפריט)(?: ארוחות)? (?:ה?שבועית?|(?:ל|של )?ה?שבוע)|(?:תכנן|תכנני|תכננו|תתכנן|תתכנני|תתכננו|לתכנן|בוא נתכנן)(?: לי| לנו)?(?: את)? ה?שבוע|מה (?:אוכלים|מבשלים|לבשל) השבוע|ה?שבוע)(?: (.+))?$/;
const TODAY = /^מה (?:אוכלים|מבשלים|לבשל|בתוכנית)(?: ל?ארוחת ערב)? (היום|הערב|מחר)$/;
const SWAP = new RegExp(`^(?:תחליף|תחליפי|תחליפו|החליפו|החלף|להחליף|תציעי? משהו אחר|משהו אחר)(?: את)? ${DAY}(?: (.+))?$`);
const CLEAR = new RegExp(`^(?:בלי|תורידו?|תורידי|להוריד|תמחקו?|למחוק|מחק|תבטלי?|לבטל)(?: את)? ${DAY}$`);
const SET = new RegExp(`^${DAY}(?: נכין| אוכלים)? (.+)$`);
const OUT = /^(אוכלים )?(בחוץ|כלום|שאריות|לא מבשלים)$/;

/**
 * "ראשון שקשוקה, שלישי פסטה". With "open", the person is in the middle of planning, so one day is enough.
 * Otherwise two are needed, because "שני בצלים" is two onions and not Monday.
 */
export function readWeek(text: string, own: Recipe[] = [], open = false): WeekMessage | undefined {
  const t = normalize(text);
  const plan = t.match(PLAN);
  if (plan) {
    const count = Number(plan[1]?.match(/(\d)\s*(?:ארוחות|ימים|ערבים)/)?.[1]) || undefined;
    if (plan[1] && !count && !readServings(plan[1]) && !/^ל-?\d{1,2}$/.test(plan[1])) return undefined;
    const servings = plan[1] ? readServings(plan[1].replace(/\d\s*(ארוחות|ימים|ערבים)/, "")) ?? (Number(plan[1].match(/^ל-?(\d{1,2})$/)?.[1]) || undefined) : undefined;
    return { type: "plan", count: count && Math.min(7, count), servings };
  }
  const today = t.match(TODAY)?.[1];
  if (today) return { type: today === "מחר" ? "tomorrow" : "today" };
  const weekday = (name: string) => DAY_NAMES.indexOf(name);
  const clear = t.match(CLEAR);
  if (clear) return { type: "clear", weekday: weekday(clear[1]!) };
  // "בפסטה" in "תחליף את שלישי בפסטה"
  const dish = (name: string) => findDish(name, own) ?? findDish(name.replace(/^[בל]-?/, ""), own);
  const swap = t.match(SWAP);
  if (swap && !swap[2]) return { type: "swap", weekday: weekday(swap[1]!) };
  if (swap) return { type: "set", days: [{ weekday: weekday(swap[1]!), dish: dish(swap[2]!) ?? null, asked: swap[2]! }] };

  let body = text, servings = readServings(text);
  if (servings) body = body.replace(/[,\s]*(?:ל-?\s*)?\d{1,2}\s*(סועדים|אנשים|מנות|איש|נפשות)/, "");
  const tail = body.match(/[,\s]+ל-?(\d{1,2})\s*$/);
  if (tail && !servings) { servings = Number(tail[1]); body = body.slice(0, tail.index); }
  const days = body.split(/[\n,;]/).map((c) => normalize(c).replace(/\s*[:\-–]\s+/, " ").replace(":", " ").trim()).filter(Boolean).map((c) => {
    const m = c.match(SET);
    return m && { weekday: weekday(m[1]!), asked: m[2]!, dish: OUT.test(m[2]!) ? null : dish(m[2]!) ?? null };
  });
  const read = days.filter((d) => !!d);
  if (!read.length || read.length < days.length) return undefined;
  const known = read.filter((d) => d.dish || OUT.test(d.asked)).length;
  if (open ? read.length === 1 && !known && read[0]!.weekday === 1 : known < 2) return undefined;
  return { type: "set", days: read, servings: servings && servings <= 50 ? servings : undefined };
}
export const eatingOut = (asked: string) => OUT.test(asked);
