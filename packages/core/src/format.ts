import { DEPARTMENTS } from "./catalog.ts";
import type { Unit } from "./parse.ts";

export interface ListItem { name: string; department: string; quantity: number; unit: Unit; optional: boolean }

const UNIT_NAMES: Record<Exclude<Unit, "unit">, [string, string]> = {
  kg: ['ק"ג', 'ק"ג'], g: ["גרם", "גרם"], l: ["ליטר", "ליטר"], ml: ['מ"ל', 'מ"ל'],
  pack: ["חבילה", "חבילות"], bottle: ["בקבוק", "בקבוקים"], can: ["פחית", "פחיות"],
};

/** "× 2", "3 חבילות", or nothing for a single item. */
export function formatAmount({ quantity, unit }: Pick<ListItem, "quantity" | "unit">): string {
  const q = Number(quantity);
  if (unit === "unit") return q === 1 ? "" : `× ${q}`;
  return q === 1 ? UNIT_NAMES[unit][0] : `${q} ${UNIT_NAMES[unit][1]}`;
}

export function formatItem(i: ListItem): string {
  const amount = formatAmount(i);
  return `• ${i.name}${amount && (i.unit === "unit" ? " " : ", ")}${amount}${i.optional ? " (אם יש)" : ""}`;
}

export function formatList(items: ListItem[]): string {
  return DEPARTMENTS.map((d) => [d, items.filter((i) => i.department === d)] as const)
    .filter(([, list]) => list.length)
    .map(([d, list]) => `*${d}*\n${list.map(formatItem).join("\n")}`)
    .join("\n\n");
}

export const countItems = (n: number) => (n === 1 ? "פריט אחד" : `${n} פריטים`);
