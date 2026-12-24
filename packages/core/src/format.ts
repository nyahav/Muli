import { DEPARTMENTS, OTHER } from "./catalog.ts";
import type { Unit } from "./parse.ts";

export interface ListItem { name: string; department: string; quantity: number; unit: Unit; optional: boolean; supplier?: string; /** Who signed up to bring it. */ takers?: { name: string }[] }

const UNIT_NAMES: Record<Exclude<Unit, "unit" | "piece">, [string, string]> = {
  kg: ['ק"ג', 'ק"ג'], g: ["גרם", "גרם"], l: ["ליטר", "ליטר"], ml: ['מ"ל', 'מ"ל'],
  pack: ["חבילה", "חבילות"], bottle: ["בקבוק", "בקבוקים"], can: ["פחית", "פחיות"],
};

/** Recipes add up to fractions, and half an onion still means buying one. */
export function shownQuantity({ quantity, unit }: Pick<ListItem, "quantity" | "unit">): number {
  const q = Number(quantity);
  if (unit === "piece") return Math.max(1, Math.ceil(q - 0.05));
  // Spoons and cups turn into odd weights: 32.5 g is shown as 40.
  if (unit === "g" || unit === "ml") return Number.isInteger(q) ? q : Math.ceil(q / 10) * 10;
  return Math.round(q * 100) / 100;
}

/** "× 2", "3 חבילות", or nothing for a single item. */
export function formatAmount({ quantity, unit }: Pick<ListItem, "quantity" | "unit">): string {
  const q = shownQuantity({ quantity, unit });
  if (unit === "piece") return `× ${q}`; // one onion for a recipe, not a kilo
  if (unit === "unit") return q === 1 ? "" : `× ${q}`;
  return q === 1 && !["g", "kg", "ml", "l"].includes(unit) ? UNIT_NAMES[unit][0] : `${q} ${UNIT_NAMES[unit][1]}`;
}

/** No bullet: WhatsApp turns it into an indented list, which pushes Hebrew away from the right edge. */
export function formatItem(i: ListItem): string {
  const amount = formatAmount(i);
  return `${i.name}${amount && (i.unit === "unit" || i.unit === "piece" ? " " : ", ")}${amount}${i.optional ? " (אם יש)" : ""}${i.takers?.length ? ` - ${i.takers.map((t) => t.name).join(", ")}` : ""}`;
}

/** So each part of the list is easy to spot in a chat. */
const EMOJI: Record<string, string> = {
  "ירקות ופירות": "🥕", "חלב וביצים": "🥛", "לחם ומאפים": "🍞", "בשר, עוף ודגים": "🍗", מזווה: "🥫", סלטים: "🥗", קפואים: "🧊",
  "חטיפים ומתוקים": "🍫", שתייה: "🧃", "ניקיון ובית": "🧽", "טיפוח ותינוקות": "🧴", חיות: "🐾", [OTHER]: "🛒",
};

export function formatList(items: ListItem[]): string {
  const suppliers = [...new Set(items.flatMap((i) => i.supplier ?? []))];
  return [
    ...DEPARTMENTS.map((d) => [d, items.filter((i) => !i.supplier && i.department === d)] as const),
    ...suppliers.map((s) => [s, items.filter((i) => i.supplier === s)] as const),
  ]
    .filter(([, list]) => list.length)
    .map(([d, list]) => `${EMOJI[list[0]!.department] ?? EMOJI[OTHER]} *${d}*\n${list.map(formatItem).join("\n")}`)
    .join("\n\n");
}

export const countItems = (n: number) => (n === 1 ? "פריט אחד" : `${n} פריטים`);
