import { DEPARTMENTS, findExact, normalize } from "./catalog.ts";

// Optional: some households buy vegetables or meat somewhere else. Whoever doesn't never sees any of this.

export interface Supplier { name: string; departments: string[] }
export const SUPERMARKET = "סופר";
export const MAX_SUPPLIERS = 8;
export const SUPPLIER_IDEAS: Supplier[] = [
  { name: "ירקן", departments: ["ירקות ופירות"] },
  { name: "קצב", departments: ["בשר, עוף ודגים"] },
  { name: "מאפייה", departments: ["לחם ומאפים"] },
  { name: "פארם", departments: ["טיפוח ותינוקות"] },
];

/** Adds or removes a supplier. A department is bought in one place, so the newest one takes it over. */
export function withSupplier(suppliers: Supplier[], { name, departments }: Supplier, on: boolean): Supplier[] {
  const others = suppliers.filter((s) => s.name !== name);
  if (!on) return others;
  const mine = [...new Set([...(suppliers.find((s) => s.name === name)?.departments ?? []), ...departments])];
  return [...others.map((s) => ({ ...s, departments: s.departments.filter((d) => !mine.includes(d)) })).filter((s) => s.departments.length), { name, departments: mine }]
    .sort((a, b) => a.name.localeCompare(b.name, "he")).slice(0, MAX_SUPPLIERS);
}

export type SupplierMessage =
  | { type: "buy"; supplier: Supplier }
  /** Back to the supermarket: these departments, or everything. */
  | { type: "back"; departments?: string[] }
  | { type: "list"; name: string };

const WORDS: [RegExp, string][] = [
  [/^(ירקות|פירות|ירק)$/, "ירקות ופירות"], [/^(בשר|בשרים|עוף|עופות|דגים)$/, "בשר, עוף ודגים"], [/^(לחם|לחמים|מאפים|חלות)$/, "לחם ומאפים"],
  [/^(גבינות|חלב|ביצים|מוצרי חלב)$/, "חלב וביצים"], [/^(סלטים)$/, "סלטים"], [/^(קפואים)$/, "קפואים"], [/^(חטיפים|ממתקים|מתוקים)$/, "חטיפים ומתוקים"],
  [/^(שתייה|שתיה|משקאות|אלכוהול|יין)$/, "שתייה"], [/^(ניקיון|חומרי ניקוי|מוצרי ניקיון)$/, "ניקיון ובית"], [/^(טיפוח|טואלטיקה|תינוקות)$/, "טיפוח ותינוקות"], [/^(חיות|אוכל לחיות)$/, "חיות"],
];
const BUY = /^(?:אני |אנחנו )?(?:קונה|קונים|קונות)(?: את)? (.+?) (?:אצל ה?|מה|ב|מ)(?!מבצע)(\S.{1,19})$/;
const LIST = /^(?:ה?רשימה|מה צריך|מה לקנות|מה קונים)? ?(?:אצל ה?|מה|ל|ב)?(.+)$/;

export function readSupplier(text: string, suppliers: Supplier[]): SupplierMessage | undefined {
  const t = normalize(text);
  if (/^(?:אני |אנחנו )?(?:קונה |קונים |קונות )?(?:הכל|הכול) (?:ב|מה)(?:סופר|יוחננוף|רמי לוי|אושר עד)$/.test(t)) return { type: "back" };
  const buy = t.match(BUY);
  if (buy) {
    const things = buy[1]!.split(/,| ו(?=\S)/).map((w) => w.trim().replace(/^ה/, "")).filter(Boolean);
    const departments = things.map((w) => WORDS.find(([p]) => p.test(w))?.[1]);
    if (departments.every((d): d is string => !!d)) {
      const unique = [...new Set(departments)];
      return /^(סופר|סופרמרקט|יוחננוף|רמי לוי|אושר עד)$/.test(buy[2]!) ? { type: "back", departments: unique } : { type: "buy", supplier: { name: buy[2]!, departments: unique } };
    }
  }
  const name = t.match(LIST)?.[1];
  // Only places they already told us about, so a grocery with the same name is safe.
  if (name && !findExact(t) && suppliers.some((s) => s.name === name)) return { type: "list", name };
  return undefined;
}

export const isSupplier = (s: unknown): s is Supplier => {
  const { name, departments } = (s ?? {}) as Supplier;
  return typeof name === "string" && name.length > 1 && name.length <= 20 && name !== SUPERMARKET
    && Array.isArray(departments) && departments.length <= DEPARTMENTS.length && departments.every((d) => DEPARTMENTS.includes(d));
};
