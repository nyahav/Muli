import { DEPARTMENTS } from "./catalog.ts";
import type { Unit } from "./parse.ts";

export interface ListItem { name: string; department: string; quantity: number; unit: Unit; optional: boolean }

const UNIT_NAMES: Record<Exclude<Unit, "unit">, [string, string]> = {
  kg: ['ק"ג', 'ק"ג'], g: ["גרם", "גרם"], l: ["ליטר", "ליטר"], ml: ['מ"ל', 'מ"ל'],
  pack: ["חבילה", "חבילות"], bottle: ["בקבוק", "בקבוקים"], can: ["פחית", "פחיות"],
};

export function formatItem(i: ListItem): string {
  const q = Number(i.quantity);
  const amount = i.unit === "unit" ? (q === 1 ? "" : ` × ${q}`) : `, ${q === 1 ? "" : `${q} `}${UNIT_NAMES[i.unit][q === 1 ? 0 : 1]}`;
  return `• ${i.name}${amount}${i.optional ? " (אם יש)" : ""}`;
}

export function formatList(items: ListItem[]): string {
  return DEPARTMENTS.map((d) => [d, items.filter((i) => i.department === d)] as const)
    .filter(([, list]) => list.length)
    .map(([d, list]) => `*${d}*\n${list.map(formatItem).join("\n")}`)
    .join("\n\n");
}

export const countItems = (n: number) => (n === 1 ? "פריט אחד" : `${n} פריטים`);
