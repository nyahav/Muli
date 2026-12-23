import { OTHER, findDepartment, findExact, normalize } from "./catalog.ts";
import { DISH_BOOK } from "./dishes.ts";
import { NUMBERS, type Unit, unitOf } from "./parse.ts";
import type { Need } from "./products.ts";
import { RULES } from "./rules.ts";

// Reads recipes without AI, and turns them into things to buy.

export type CookUnit = Unit | "cup" | "spoon" | "tsp" | "clove" | "pinch" | "bunch";
export interface Ingredient {
  key: string; name: string; department: string;
  /** Null when the recipe doesn't say, like "מלח לפי הטעם". We never invent an amount. */
  quantity: number | null;
  unit: CookUnit;
  optional: boolean;
}
export interface Recipe {
  name: string; servings: number; ingredients: Ingredient[];
  /** idea: suggested by Muli. own: came from the household. */
  source: "idea" | "own";
  steps?: string;
  /** False when a pasted recipe didn't say how many it feeds. */
  servingsKnown?: boolean;
}
/** A recipe someone is about to cook. "have" lists what is already at home. */
export interface Dish { recipe: Recipe; servings: number; have: string[] }

export const MAX_SERVINGS = 50;
const DEFAULT_SERVINGS = 4;
const MAX_INGREDIENTS = 60;

// ---------- Reading one ingredient ----------

const COOK_UNITS = new Map<string, CookUnit>(([
  ["cup", "כוס כוסות"], ["spoon", "כף כפות"], ["tsp", "כפית כפיות"], ["clove", "שן שיני שיניים"],
  ["pinch", "קורט קמצוץ מעט קצת טיפה"], ["bunch", "צרור צרורות אגודה חופן"], ["piece", "יחידה יחידות יח"], ["pack", "גביע גביעים מיכל"],
] as [CookUnit, string][]).flatMap(([u, words]) => words.split(" ").map((w) => [w, u] as const)));
const cookUnit = (w?: string) => (w === undefined ? undefined : COOK_UNITS.get(w) ?? unitOf.get(w));
const FRACTIONS: Record<string, number> = { חצי: 0.5, רבע: 0.25, שליש: 1 / 3, וחצי: 0.5, ורבע: 0.25, ושליש: 1 / 3 };
const VULGAR: Record<string, number> = { "½": 1 / 2, "¼": 1 / 4, "¾": 3 / 4, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 1 / 8 };

// Different words for the same thing to buy.
const SAME: [RegExp, string][] = [
  [/^(מיץ )?(מ?לימון סחוט|מיץ (מ|של )?(חצי )?לימון.*|מיץ לימון.*)$/, "לימונים"],
  [/^(חלמון|חלמונים|חלבון|חלבונים|חלבוני ביצה|חלבוני ביצים)$/, "ביצים"],
  [/^(בשר )?(בקר |עגל )?טחון$|^בשר (בקר|עגל) טחון$/, "בשר טחון"],
  [/^(פילה|נתחי|פרוסות) (דג|דגים)( לבן)?$|^דג לבן$|^(פילה )?(נסיכת הנילוס|מושט|בורי|לברק)$/, "דגים"],
  [/^(פילה|נתחי) סלמון$/, "סלמון"],
  [/^(פילה|נתחי) אמנון$/, "אמנון"],
  [/^(כרעי|ירכי|ירכיי) עוף$/, "כרעיים"],
  [/^שוקי עוף$/, "שוקיים"],
  [/^(פילה עוף|חזה עוף פרוס)$/, "חזה עוף"],
  [/^פפריקה (מתוקה|אדומה|חריפה|מעושנת)$/, "פפריקה"],
  [/^(גרגרי|גרגירי) חומוס.*$/, "חומוס יבש"],
  [/^שיני שום$/, "שום"],
];
const WATER = /^(מים|מי ברז)( (רותחים|פושרים|חמים|קרים|חמימים|קרח))?$/;
const TAIL = /\s(לפי ה?(טעם|צורך)|להגשה|לטיגון|לקישוט|לשימון|לציפוי|לעיטור|להברשה|לקימוח|או|ללא|בלי|בטמפרטורת|בערך|בקירוב)(\s.*)?$/;
const DESCRIPTION = /^(קצוצ|קצוץ|חתוכ|חתוך|פרוס|מגורר|טרי|גדול|בינונ|קטנ|קטן|דק|עב|קלופ|קלוף|כתוש|טחונ|טחון|גרוס|לבן|לבנה|לבנים|רגיל|איכות|בשל|רכ|רך|קר|חמ|סחוט|מומס|מבושל|מסונן|מסוננ|שטופ|שטוף|מנופ|שלמ|שלם|נקי|מופשר|קפוא|יבש|אדומ|אדום|ירוק|צהוב|פריכ|מתוק|מוקצפ|נא|קשה|קשות|חופשי|גס|אורגני|גדושה|גדושות|שטוחה|שטוחות|\d+%?$)/;

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Makes "1½", "1/2" and "2-3" readable. A range becomes its larger end, so nobody runs short. */
function readable(line: string): string {
  return line
    .replace(/(\d+)?\s*([½¼¾⅓⅔⅛])/g, (_, n, f) => ` ${round(Number(n ?? 0) + VULGAR[f]!)} `)
    .replace(/(?:(\d+)\s+)?(\d+)\s*[/⁄]\s*(\d+)/g, (all, n, a, b) => (Number(b) ? String(round(Number(n ?? 0) + Number(a) / Number(b))) : all))
    .replace(/(\d+(?:\.\d+)?)\s*[-–—]\s*(\d+(?:\.\d+)?)/g, "$2")
    .replace(/(\d)(?=[א-ת])/g, "$1 ");
}

interface Amount { quantity: number | null; unit: CookUnit; used: number }

/** Reads an amount at the start of the words: "2 וחצי כוסות", "כף וחצי", "חצי כפית", "קורט". */
function takeAmount(words: string[]): Amount | undefined {
  const num = (w?: string) => (w === undefined ? undefined : /^\d+([.,]\d+)?$/.test(w) ? Number(w.replace(",", ".")) : (FRACTIONS[w] ?? NUMBERS[w]));
  let i = 0;
  let quantity = words[0] === "שלושת" && words[1] === "רבעי" ? ((i = 2), 0.75) : num(words[0]?.startsWith("ו") ? undefined : words[0]);
  if (quantity !== undefined && i === 0) i = 1;
  const more = () => { const w = words[i]; if (w?.startsWith("ו") && FRACTIONS[w]) { quantity = (quantity ?? 1) + FRACTIONS[w]!; i++; } };
  if (quantity !== undefined) more();
  const unit = cookUnit(words[i]);
  if (unit) { i++; more(); }
  if (quantity === undefined && !unit) return undefined;
  if (unit === "pinch") return { quantity: null, unit, used: i };
  return { quantity: round(quantity ?? 1), unit: unit ?? "piece", used: i };
}

/** The thing to buy, without how to cut it. */
function resolve(words: string): { name: string; department: string } {
  const swap = (s: string) => SAME.find(([r]) => r.test(s))?.[1] ?? s;
  const all = swap(words).split(" ");
  for (let n = all.length; n > 0; n--) {
    const known = findExact(swap(all.slice(0, n).join(" ")));
    const rest = all.slice(n);
    // "עגבניות קצוצות דק" is tomatoes, but "חלב מרוכז" is not milk.
    if (known && (!rest.length || DESCRIPTION.test(rest[0]!) || /^[לב][א-ת]{3,}/.test(rest[0]!))) return known;
  }
  const end = all.findIndex((w, i) => i > 0 && DESCRIPTION.test(w));
  const name = (end > 0 ? all.slice(0, end) : all).join(" ");
  return { name, department: findDepartment(name) ?? OTHER };
}

export function parseIngredient(line: string): Ingredient | undefined {
  const optional = /אופציונלי|לא חובה|אם יש/.test(line);
  // "קופסה (400 גרם) עגבניות מרוסקות": the weight in brackets is more exact than the box.
  const inside = takeAmount(normalize(readable(line.match(/\(([^)]*)\)/)?.[1] ?? "")).split(" "));
  const text = normalize(readable(line.replace(/\([^)]*\)?/g, " ")))
    .replace(/^(?:[-–•·*+▢□◦✓]+|\d+[.)](?=\s))\s*/, "")
    .replace(/\s*[-–:=]\s+/g, " ").replace(/(אופציונלי|לא חובה|ו?אם יש)/g, " ").replace(/\s+/g, " ").trim();
  let words = text.split(" ");
  let amount = takeAmount(words);
  if (amount) words = words.slice(amount.used);
  else {
    for (let i = 1; i < words.length && !amount; i++) {
      const end = takeAmount(words.slice(i));
      if (end && i + end.used === words.length) { amount = end; words = words.slice(0, i); }
    }
  }
  const canned = amount?.unit === "can" || /קופס|שימור/.test(text);
  if (words[0] === "של") words = words.slice(1);
  while (words.length > 1 && /^(גדוש|שטוח|מלא|נדיב)/.test(words[0]!)) words = words.slice(1);
  const name = ` ${words.join(" ")}`.replace(TAIL, "").trim();
  if (name.length < 2 || name.length > 60 || WATER.test(name)) return undefined;
  if (amount && inside && ["g", "kg", "ml", "l"].includes(inside.unit) && ["pack", "can", "bottle", "piece"].includes(amount.unit) && inside.quantity) {
    amount = { ...inside, quantity: inside.quantity * (amount.quantity ?? 1) };
  }
  const spoonful = !amount || amount.quantity === null || amount.unit === "tsp" || amount.unit === "spoon";
  let known = name === "פלפל" && spoonful ? { name: "פלפל שחור", department: "מזווה" } : resolve(name);
  if (canned && known.name === "חומוס יבש") known = { name: "חומוס בקופסה", department: "מזווה" };
  return { key: known.name, name: known.name, department: known.department, quantity: amount?.quantity ?? null, unit: amount?.unit ?? "piece", optional };
}

// ---------- Reading a whole recipe ----------

const START = /^(ה?מצרכים|ה?מרכיבים|ה?רכיבים|מה צריך|חומרים)(\s|:|$)/;
const STEPS = /^(אופן ה?הכנה|אופן ה?כנה|הוראות( הכנה)?|הכנה|איך מכינים|דרך ה?הכנה|שלבי ה?הכנה)(\s|:|$)/;
const SERVINGS = [
  /(?:^|\s)ל-?\s*(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?\s*(?:סועדים|אנשים|מנות|איש|נפשות)/,
  /(?:מספר (?:מנות|סועדים)|מנות|סועדים)\s*:?\s*(\d{1,2})/,
  /(?:^|\s)(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?\s*(?:סועדים|אנשים|מנות|נפשות)/,
];

export function readServings(text: string): number | undefined {
  for (const r of SERVINGS) {
    const m = text.match(r);
    const n = Number(m?.[2] ?? m?.[1]);
    if (n >= 1 && n <= MAX_SERVINGS) return n;
  }
  return undefined;
}

const hasAmount = (line: string) => {
  const i = /[:：]\s*$/.test(line) ? undefined : parseIngredient(line);
  return !!i && (i.quantity !== null || i.unit === "pinch");
};

/** Does this message look like a pasted recipe, and not a shopping list? */
export function looksLikeRecipe(text: string): boolean {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length < 3) return false;
  if (lines.some((l) => START.test(normalize(l)) || STEPS.test(normalize(l)))) return true;
  const cooking = lines.filter((l) => normalize(readable(l)).split(" ").some((w) => ["cup", "spoon", "tsp", "clove", "pinch"].includes(COOK_UNITS.get(w) ?? "")));
  return cooking.length >= 2 && lines.filter(hasAmount).length >= 3;
}

/** Reads ingredients, one per line or separated by commas. */
export function parseIngredients(lines: string[]): Ingredient[] {
  const found = new Map<string, Ingredient>();
  for (const line of lines) {
    // After a comma there is either another ingredient or a note: "2 עגבניות, קצוצות".
    const [first, ...others] = line.replace(/\([^)]*\)/g, (m) => m.replaceAll(",", " ")).split(/,(?!\d)|(?<!\d),|;/);
    const parts = [first!, ...others.filter((o) => hasAmount(o) || !!findExact(normalize(o)))].flatMap(splitAnd);
    for (const part of parts) {
      const next = part.trim() && parseIngredient(part);
      if (!next) continue;
      const old = found.get(next.key);
      // The same thing twice, as in the dough and in the sauce.
      if (!old) found.set(next.key, next);
      else if (old.quantity === null) found.set(next.key, next);
      else if (next.quantity !== null) {
        const sum = combine(toBuy(old), toBuy(next));
        if (old.unit === next.unit) old.quantity = round(old.quantity + next.quantity);
        else if (sum) { old.quantity = sum.quantity; old.unit = sum.unit; }
      }
    }
  }
  return [...found.values()].slice(0, MAX_INGREDIENTS);
}

/** "מלח ופלפל" is two things, "שמן זית" is one. Only for things without an amount. */
function splitAnd(part: string): string[] {
  const words = normalize(part).split(" ");
  const at = words.findIndex((w, i) => i > 0 && /^ו[א-ת]{2,}/.test(w) && !FRACTIONS[w] && !findExact(w) && findExact(words.slice(i).join(" ").slice(1).replace(TAIL, "")));
  if (at < 1 || !findExact(words.slice(0, at).join(" ")) && takeAmount(words)) return [part];
  return [words.slice(0, at).join(" "), ...splitAnd(words.slice(at).join(" ").slice(1))];
}

/** Turns pasted text into a recipe. Undefined when no ingredients were found. */
export function parseRecipe(text: string): Recipe | undefined {
  const lines = text.split("\n").map((l) => l.replace(/[*_]{1,2}(?=\S)|(?<=\S)[*_]{1,2}/g, "").trim()).filter(Boolean);
  const kinds = lines.map(normalize);
  const start = kinds.findIndex((l) => START.test(l));
  const steps = kinds.findIndex((l, i) => i > start && STEPS.test(l));
  const title = lines.slice(0, start < 0 ? 1 : Math.max(start, 0)).find((l) => !hasAmount(l) && !readServings(l.replace(/^.*?(?=ל-?\s*\d)/, "")) || /מתכון/.test(l))
    ?? (start !== 0 && lines[0] && !hasAmount(lines[0]) ? lines[0] : undefined);
  const inline = start >= 0 ? lines[start]!.split(":").slice(1).join(":").trim() : "";
  const body = [inline, ...lines.slice(start + 1, steps < 0 ? undefined : steps)].filter((l) => l && l !== title)
    // Headings such as "לרוטב:", links, and the servings line are not ingredients.
    .filter((l) => !/:\s*$/.test(l) && !/https?:/.test(l) && !(readServings(l) && !findExact(parseIngredient(l)?.name ?? "")));
  // Without a "steps" heading, long sentences are instructions.
  const ingredients = parseIngredients(body.filter((l) => l.split(/\s+/).length <= 12 || l.includes(",") && hasAmount(l)));
  if (!ingredients.length) return undefined;
  const servings = readServings(text);
  const name = (title ?? "").replace(/^מתכון\s*(ל-?|של )?\s*/, "").replace(/\s*[-–,(]?\s*(?:ל-?)?\s*\d{1,2}(\s*[-–]\s*\d{1,2})?\s*(סועדים|אנשים|מנות|נפשות).*$/, "").replace(/\s*[-–|]\s*מתכון.*$/, "").replace(/[:.]+$/, "").trim().slice(0, 60);
  return {
    name: name || "מתכון בלי שם", servings: servings ?? DEFAULT_SERVINGS, servingsKnown: servings !== undefined, ingredients, source: "own",
    ...(steps >= 0 && { steps: lines.slice(steps + 1).join("\n").slice(0, 4000) }),
  };
}

// ---------- From cooking to shopping ----------

const ML = { cup: 240, spoon: 15, tsp: 5 };
/** Grams in one cup, for things sold by weight. */
const CUP_GRAMS: Record<string, number> = {
  קמח: 140, "קמח סולת": 170, סוכר: 200, "אבקת סוכר": 120, אורז: 200, בורגול: 180, קוסקוס: 180, פתיתים: 190, קינואה: 180, עדשים: 200, שעועית: 190, "חומוס יבש": 180,
  "שיבולת שועל": 90, "פירורי לחם": 110, "קמח תירס": 150, קורנפלור: 125, קקאו: 100, "קוקוס טחון": 85, שומשום: 145, "אגוזי מלך": 110, שקדים: 145, בוטנים: 145,
  צנוברים: 135, צימוקים: 150, דבש: 340, סילאן: 330, ריבה: 320, טחינה: 250, מיונז: 230, קטשופ: 270, חרדל: 250, "חרדל דיזון": 250, "רסק עגבניות": 260,
  "עגבניות מרוסקות": 245, "שוקולד למריחה": 290, "חמאת בוטנים": 260, חמאה: 225, מלח: 290, "גבינה לבנה": 240, קוטג: 225, ריקוטה: 245, "גבינת שמנת": 230,
  פרמזן: 100, מוצרלה: 115, "גבינה צהובה": 115, "גבינה בולגרית": 150, פטה: 150, "אפונה קפואה": 145, זיתים: 140, "אבקת מרק": 150, "שוקולד מריר": 170,
  "אבקת אפייה": 190, "סודה לשתייה": 220, "סוכר וניל": 200, שמרים: 150,
};
const SPICE_CUP = 110;
const PRODUCE_CUP = 150;
const JUICE_OF_LEMON = 45;
const CLOVES = 10;

/** What to buy for this ingredient. Counts use "piece", which may be a fraction until everything is added up. */
export function toBuy(i: Ingredient, factor = 1): Need {
  const rule = RULES[i.key];
  const need = (quantity: number, unit: Unit): Need => ({ name: i.name, quantity: round(quantity * factor), unit });
  if (i.quantity === null) return { name: i.name, quantity: 1, unit: "piece" };
  const q = i.quantity;
  switch (i.unit) {
    case "clove": return need(q / CLOVES, "piece");
    case "bunch": case "piece": case "unit": return need(q, "piece");
    case "pinch": return { name: i.name, quantity: 1, unit: "piece" };
    case "can": case "pack": case "bottle": return i.unit === "can" && rule?.pieces ? need(q, "piece") : need(q, i.unit);
    case "g": case "kg": case "l": return need(q, i.unit);
    default: {
      const ml = q * (i.unit === "ml" ? 1 : ML[i.unit]);
      if (i.key === "לימונים") return need(ml / JUICE_OF_LEMON, "piece");
      const cup = CUP_GRAMS[i.key] ?? (rule?.kg ? PRODUCE_CUP : i.department === "מזווה" && rule?.size && rule.size[1] <= 130 ? SPICE_CUP : undefined);
      if (cup) return need((ml / ML.cup) * cup, "g");
      if (i.department === "ירקות ופירות") return need(ml / ML.cup, "piece"); // about a bunch of herbs
      return need(ml, "ml");
    }
  }
}

interface Amounted { quantity: number; unit: Unit }
const SCALE: Partial<Record<Unit, [number, "g" | "ml"]>> = { g: [1, "g"], kg: [1000, "g"], ml: [1, "ml"], l: [1000, "ml"] };

function measure({ quantity: q, unit }: Amounted, name: string): { n: number; of: "g" | "ml" | "piece" } | undefined {
  const rule = RULES[findExact(name)?.name ?? ""];
  const scale = SCALE[unit];
  if (scale) return { n: q * scale[0], of: scale[1] };
  if (unit === "unit") {
    if (rule?.kg) return q === 1 && rule.kg < 0.5 ? { n: 1000, of: "g" } : { n: q, of: "piece" }; // "עגבניות" means about a kilo
    if (rule?.pieces) return { n: q >= 6 ? q : q * rule.pieces, of: "piece" };
    return undefined;
  }
  return unit === "piece" ? { n: q, of: "piece" } : undefined;
}

const tidy = (n: number, of: "g" | "ml" | "piece"): Amounted =>
  of === "piece" ? { quantity: round(n), unit: "piece" } : n >= 1000 ? { quantity: round(n / 1000), unit: of === "g" ? "kg" : "l" } : { quantity: round(n), unit: of };

/** Adds (or with sign -1, takes off) an amount of the same thing. Undefined when they can't be compared. */
export function combine(old: Need, extra: Need, sign: 1 | -1 = 1): Amounted | undefined {
  if (old.unit === extra.unit && old.unit !== "unit" && !SCALE[old.unit]) return { quantity: round(old.quantity + sign * extra.quantity), unit: old.unit };
  const rule = RULES[findExact(old.name)?.name ?? ""];
  let a = measure(old, old.name), b = measure(extra, old.name);
  // Counted packages against an exact amount: use the usual package.
  if (!a && b && b.of !== "piece" && rule?.size) a = { n: old.quantity * ((rule.size[0] + rule.size[1]) / 2), of: b.of };
  if (!a && b?.of === "piece") a = { n: old.quantity, of: "piece" };
  if (!a || !b) return undefined;
  if (a.of !== b.of) {
    if (!rule?.kg || a.of === "ml" || b.of === "ml") return undefined;
    const grams = (m: typeof a) => (m!.of === "piece" ? m!.n * rule.kg! * 1000 : m!.n);
    return tidy(grams(a) + sign * grams(b), "g");
  }
  return tidy(a.n + sign * b.n, a.of);
}

/** Adds what a recipe needs to something that is already on the list. */
export function addNeed(old: Need, extra: Need): Amounted {
  const rule = RULES[findExact(old.name)?.name ?? ""];
  // "קמח" with no amount means a package, and that package is for the recipe too.
  if (old.unit === "unit" && old.quantity === 1 && !rule?.kg && !rule?.pieces) {
    return extra.unit === "piece" ? { quantity: Math.max(1, extra.quantity), unit: "piece" } : { quantity: extra.quantity, unit: extra.unit };
  }
  return combine(old, extra) ?? { quantity: old.quantity + 1, unit: old.unit };
}

export const factorOf = (d: Dish) => d.servings / d.recipe.servings;

/** Everything to buy for these dishes, added up before rounding to packages. */
export function shoppingFor(dishes: Dish[]): (Need & { key: string; department: string; optional: boolean })[] {
  const all = new Map<string, Need & { key: string; department: string; optional: boolean }>();
  for (const d of dishes) {
    for (const i of d.recipe.ingredients) {
      if (d.have.includes(i.key)) continue;
      const need = toBuy(i, factorOf(d)), old = all.get(i.key);
      if (!old) all.set(i.key, { ...need, key: i.key, department: i.department, optional: i.optional });
      else all.set(i.key, { ...old, ...(combine(old, need) ?? { quantity: old.quantity + 1, unit: old.unit }), optional: old.optional && i.optional });
    }
  }
  return [...all.values()];
}

/** Things most kitchens have, as long as the recipe needs only a little. */
const PANTRY = new Set(["שמן", "שמן זית", "מלח", "פלפל שחור", "פפריקה", "כמון", "כורכום", "סוכר", "קמח", "חומץ", "אבקת מרק", "קינמון", "אורגנו", "טימין", "עלי דפנה",
  "בהרט", "ראס אל חנות", "קארי", "אגוז מוסקט", "אבקת שום", "צ'ילי גרוס", "אבקת אפייה", "סודה לשתייה", "סוכר וניל", "תמצית וניל", "קורנפלור", "חוואיג'"]);

export function likelyAtHome({ ingredients }: Recipe, factor = 1): string[] {
  return ingredients.filter((i) => {
    if (!PANTRY.has(i.key)) return false;
    const n = toBuy(i, factor);
    return i.quantity === null || (n.unit !== "kg" && n.unit !== "l" && ((n.unit !== "g" && n.unit !== "ml") || n.quantity <= 120));
  }).map((i) => i.key);
}

export const planDish = (recipe: Recipe, servings = recipe.servings): Dish => ({ recipe, servings, have: likelyAtHome(recipe, servings / recipe.servings) });

// ---------- Showing amounts ----------

const COOK_NAMES: Record<CookUnit, [string, string]> = {
  cup: ["כוס", "כוסות"], spoon: ["כף", "כפות"], tsp: ["כפית", "כפיות"], clove: ["שן", "שיניים"], pinch: ["קורט", "קורט"], bunch: ["צרור", "צרורות"],
  piece: ["", ""], unit: ["", ""], g: ["גרם", "גרם"], kg: ['ק"ג', 'ק"ג'], ml: ['מ"ל', 'מ"ל'], l: ["ליטר", "ליטר"],
  pack: ["חבילה", "חבילות"], bottle: ["בקבוק", "בקבוקים"], can: ["קופסה", "קופסאות"],
};
const PARTS: [number, string][] = [[0, ""], [0.25, "¼"], [1 / 3, "⅓"], [0.5, "½"], [2 / 3, "⅔"], [0.75, "¾"], [1, ""]];

/** The amount as a cook would say it: "1½ כוסות", "3 שיניים". */
export function formatCooking(i: Ingredient, factor = 1): string {
  if (i.quantity === null) return i.unit === "pinch" ? "קורט" : "";
  let q = i.quantity * factor, unit = i.unit;
  if (unit === "g" && q >= 1000) { q /= 1000; unit = "kg"; }
  if (unit === "ml" && q >= 1000) { q /= 1000; unit = "l"; }
  let shown: string;
  if (unit === "g" || unit === "ml") shown = String(Math.max(1, q >= 20 ? Math.round(q / 5) * 5 : Math.round(q)));
  else if (unit === "kg" || unit === "l") shown = String(Math.round(q * 100) / 100);
  else {
    const [part, sign] = PARTS.reduce((best, p) => (Math.abs(q % 1 - p[0]) < Math.abs(q % 1 - best[0]) ? p : best));
    const whole = Math.floor(q) + (part === 1 ? 1 : 0);
    shown = whole || sign ? `${whole || ""}${sign}` : "¼";
  }
  const [one, many] = COOK_NAMES[unit];
  if (!one) return shown;
  return shown === "1" && !["g", "kg", "ml", "l"].includes(unit) ? one : `${shown} ${["½", "¼", "⅓", "⅔", "¾"].includes(shown) ? one : many}`;
}

/** Back to text, so a recipe can be corrected by hand. */
export const recipeText = (r: Recipe) =>
  [r.name, `ל-${r.servings} סועדים`, "מצרכים:", ...r.ingredients.map((i) => `${formatCooking(i)} ${i.name}${i.optional ? " (לא חובה)" : ""}`.trim()), ...(r.steps ? ["אופן ההכנה:", r.steps] : [])].join("\n");

// ---------- Finding a dish by name ----------

export interface Idea { names: string[]; recipe: Recipe }

/** Muli's own suggestions, written by hand. */
export const IDEAS: Idea[] = DISH_BOOK.map((line) => {
  const [names, servings, ingredients] = line.split("|").map((s) => s.trim());
  const all = names!.split("/");
  return { names: all, recipe: { name: all[0]!, servings: Number(servings), ingredients: parseIngredients(ingredients!.split(", ")), source: "idea" } };
});

/** Lets "השקשוקה" and "קציצה" meet "שקשוקה" and "קציצות". */
export const dishKey = (name: string) => normalize(name).split(" ").map((w) => (w.length > 4 ? w.replace(/(יות|ות|ים|ה)$/, "") : w)).join(" ");
const ideas = new Map(IDEAS.flatMap((i) => i.names.map((n) => [dishKey(n), i.recipe] as const)));

/** Household recipes come first, then Muli's ideas. */
export function findDish(name: string, own: Recipe[] = []): Recipe | undefined {
  const keys = [name, name.replace(/^ה(?=\S{3})/, "")].map(dishKey);
  return own.find((r) => keys.includes(dishKey(r.name))) ?? keys.map((k) => ideas.get(k)).find(Boolean);
}

export interface RecipeRequest { dishes: Recipe[]; servings?: number; /** Everything else in the message, for the list. */ rest: string[]; /** Asked for as a recipe, but unknown. */ unknown?: string }

const PEOPLE = "אחד שניים שלושה ארבעה חמישה שישה שבעה שמונה תשעה עשרה".split(" ");
const LEAD = /^((היום|מחר|הערב|השבוע|בשבת|לשבת|בשישי|ליום שישי|ביום \S+|לארוחת \S+)\s+)?((אני|אנחנו)\s+)?((רוצה|רוצים|בא לי|בא לנו|צריך|צריכה|צריכים)\s+)?((להכין|לבשל|מכין|מכינה|מכינים|מבשל|מבשלת|מבשלים|נכין)\s+)?(את\s+)?/;

/** "בשישי דגים מרוקאים, חלה וסלט גזר, ל-4". Undefined when the message isn't about a dish. */
export function readRecipeRequest(text: string, own: Recipe[] = []): RecipeRequest | undefined {
  if (looksLikeRecipe(text)) return undefined;
  let t = text.trim().replace(/[!?.]+$/, "");
  const forced = /^(תן לי |תני לי |יש לך |אפשר )?מתכון\s+(ל-?|של )?/;
  const asked = forced.test(t);
  t = t.replace(forced, "").replace(/\n/g, ",");
  let servings = readServings(t);
  t = t.replace(/[,\s]*(?:ל-?\s*)?\d{1,2}(\s*[-–]\s*\d{1,2})?\s*(סועדים|אנשים|מנות|איש|נפשות)/, "");
  const last = t.match(/[,\s]+ל-?\s*(\d{1,2})$/) ?? t.match(new RegExp(`[,\\s]+ל-?(${PEOPLE.join("|")})$`));
  if (last && servings === undefined) {
    const n = Number(last[1]) || PEOPLE.indexOf(last[1]!) + 1;
    if (n >= 1 && n <= MAX_SERVINGS) { servings = n; t = t.slice(0, last.index); }
  }
  const dishes: Recipe[] = [], rest: string[] = [];
  const lead = t.match(LEAD)?.[0] ?? "";
  const cooking = asked || servings !== undefined || /להכין|לבשל|מכינ|מבשל|נכין/.test(lead);
  for (const chunk of t.slice(lead.length).split(",").map((c) => c.trim()).filter(Boolean)) take(chunk);
  if (!dishes.length) return asked && t.trim() ? { dishes, servings, rest: [], unknown: t.trim().slice(0, 60) } : undefined;
  return { dishes, servings, rest };

  function take(chunk: string): void {
    const dish = known(chunk);
    if (dish) { dishes.push(dish); return; }
    const words = chunk.split(/\s+/);
    for (let i = 1; i < words.length; i++) {
      if (!/^ו./.test(words[i]!)) continue;
      const before = words.slice(0, i).join(" "), after = [words[i]!.slice(1), ...words.slice(i + 1)].join(" ");
      if (known(before) || known(after)) { take(before); take(after); return; }
    }
    rest.push(chunk);
  }
  /** "שניצל" alone is something to buy. It becomes a dish only when the person talks about cooking. */
  function known(name: string) { return cooking || !findExact(name) ? findDish(name, own) : undefined; }
}

/** Checks a recipe from the network before we trust it. */
export function readRecipe(input: unknown): Recipe | undefined {
  const r = input as Recipe;
  const text = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
  if (!r || !text(r.name, 60) || !Number.isInteger(r.servings) || r.servings < 1 || r.servings > MAX_SERVINGS) return undefined;
  if (!Array.isArray(r.ingredients) || !r.ingredients.length || r.ingredients.length > MAX_INGREDIENTS) return undefined;
  if (r.steps !== undefined && !(typeof r.steps === "string" && r.steps.length <= 4000)) return undefined;
  const ingredients: Ingredient[] = [];
  for (const i of r.ingredients) {
    if (!i || !text(i.name, 60) || !Object.hasOwn(COOK_NAMES, i.unit) || !(i.quantity === null || (typeof i.quantity === "number" && i.quantity > 0 && i.quantity < 10_000))) return undefined;
    // Names and departments are worked out here again, so the page can't make up either.
    const known = findExact(i.name);
    ingredients.push({ key: known?.name ?? normalize(i.name), name: known?.name ?? i.name, department: known?.department ?? findDepartment(i.name) ?? OTHER, quantity: i.quantity, unit: i.unit, optional: i.optional === true });
  }
  return { name: r.name.trim(), servings: r.servings, ingredients, source: r.source === "idea" ? "idea" : "own", ...(r.steps && { steps: r.steps }) };
}
