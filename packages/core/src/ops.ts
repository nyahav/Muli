import type { Match, Product } from "./products.ts";
import { type ParsedItem, type Unit, parseItems } from "./parse.ts";

// What the page can do to a list. The page applies these at once, and the server applies them again later.
// Each one sets a final state, so receiving it twice changes nothing.
export type Op = { basketId: string } & (
  | { type: "add"; text: string }
  | { type: "check"; key: string; checked: boolean }
  | { type: "quantity"; key: string; quantity: number }
  | { type: "remove"; key: string }
  | { type: "choose"; key: string; product: Product }
  | { type: "finish"; carry: boolean }
);
export interface BasketItem {
  key: string; name: string; department: string; quantity: number; unit: Unit; optional: boolean; checked: boolean;
  /** Missing until the server has looked for a product. */
  match?: Match; product?: Product;
  /** Recipes that need it. */
  recipes?: string[];
}
export interface Basket { id: string; items: BasketItem[]; recipes?: { id: string; name: string; servings: number }[] }

export const MAX_QUANTITY = 9999;

export function applyOp(basket: Basket, op: Op): Basket {
  if (op.basketId !== basket.id) return basket;
  const change = (key: string, patch: Partial<BasketItem>) =>
    ({ ...basket, items: basket.items.map((i) => (i.key === key ? { ...i, ...patch } : i)) });
  switch (op.type) {
    case "check": return change(op.key, { checked: op.checked });
    case "quantity": return change(op.key, { quantity: op.quantity });
    case "choose": return change(op.key, { match: "ready", product: op.product });
    case "remove": return { ...basket, items: basket.items.filter((i) => i.key !== op.key) };
    case "finish": return { ...basket, recipes: op.carry ? basket.recipes : [], items: op.carry ? basket.items.filter((i) => !i.checked) : [] };
    case "add": return parseItems(op.text).reduce(addItem, basket);
  }
}

function addItem(basket: Basket, p: ParsedItem): Basket {
  const old = basket.items.find((i) => i.key === p.key);
  if (!old) {
    const { key, name, department, quantity, unit, optional } = p;
    return { ...basket, items: [...basket.items, { key, name, department, quantity, unit, optional, checked: false }] };
  }
  const next = { ...old, checked: false, ...(p.explicit ? { quantity: p.quantity, unit: p.unit } : {}) };
  return { ...basket, items: basket.items.map((i) => (i === old ? next : i)) };
}

/** Checks data from the network before we trust it. */
export function readOps(input: unknown): Op[] | undefined {
  if (!Array.isArray(input) || input.length > 200) return undefined;
  const text = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
  const ok = input.every((o) => {
    if (!o || typeof o !== "object" || !text(o.basketId, 20) || !/^\d+$/.test(o.basketId)) return false;
    switch (o.type) {
      case "add": return text(o.text, 2000);
      case "check": return text(o.key, 500) && typeof o.checked === "boolean";
      case "quantity": return text(o.key, 500) && typeof o.quantity === "number" && o.quantity > 0 && o.quantity <= MAX_QUANTITY;
      case "remove": return text(o.key, 500);
      case "choose": return text(o.key, 500) && text(o.product?.id, 18) && /^\d+$/.test(o.product.id); // the server looks up the rest
      case "finish": return typeof o.carry === "boolean";
      default: return false;
    }
  });
  return ok ? (input as Op[]) : undefined;
}
