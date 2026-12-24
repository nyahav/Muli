import type { Match, Product } from "./products.ts";
import { type Supplier, isSupplier, withSupplier } from "./suppliers.ts";
import { aisleOf } from "./aisles.ts";
import { normalize } from "./catalog.ts";
import { type ParsedItem, type Unit, parseNew } from "./parse.ts";

// What the page can do to a list. The page applies these at once, and the server applies them again later.
// Each one sets a final state, so receiving it twice changes nothing.
export type Op = { basketId: string } & (
  | { type: "add"; text: string }
  | { type: "check"; key: string; checked: boolean }
  | { type: "quantity"; key: string; quantity: number }
  | { type: "remove"; key: string }
  | { type: "choose"; key: string; product: Product }
  /** Exactly this product, from the search. */
  | { type: "product"; product: Product }
  | { type: "finish"; carry: boolean }
  /** Where one item is bought. Null is the supermarket. */
  | { type: "place"; key: string; supplier: string | null }
  | { type: "supplier"; supplier: Supplier; on: boolean }
);
export interface BasketItem {
  key: string; name: string; department: string; quantity: number; unit: Unit; optional: boolean; checked: boolean;
  /** Missing until the server has looked for a product. */
  match?: Match; product?: Product;
  /** Recipes that need it. */
  recipes?: string[];
  /** Missing for the supermarket. */
  supplier?: string;
}
export interface Basket { id: string; items: BasketItem[]; recipes?: { id: string; name: string; servings: number }[]; suppliers?: Supplier[] }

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
    case "product": {
      const same = basket.items.find((i) => i.product?.id === op.product.id);
      return same ? change(same.key, { checked: false }) : { ...basket, items: [...basket.items, { ...productItem(basket.items, op.product), optional: false, checked: false, match: "ready", product: op.product }] };
    }
    case "finish": return { ...basket, recipes: op.carry ? basket.recipes : [], items: op.carry ? basket.items.filter((i) => !i.checked) : [] };
    case "place": return change(op.key, at(op.supplier ?? undefined));
    case "supplier": {
      const suppliers = withSupplier(basket.suppliers ?? [], op.supplier, op.on);
      const items = basket.items.map((i) => ({ ...i, ...at(suppliers.find((s) => s.departments.includes(i.department))?.name) }));
      return { ...basket, suppliers, items };
    }
    case "add": return parseNew(op.text).reduce(addItem, basket);
  }
}

/** How one exact product is written on the list. */
export function productItem(items: Pick<BasketItem, "key">[], product: Product): Pick<BasketItem, "key" | "name" | "department" | "quantity" | "unit"> {
  const plain = normalize(product.name);
  return { key: items.some((i) => i.key === plain) ? `${plain} ${product.id}` : plain, name: product.name, department: aisleOf(product.name), quantity: 1, unit: product.weighted ? "kg" : "unit" };
}

/** Prices are the supermarket's, so they go when an item moves. The server fills them in when it comes back. */
const at = (supplier?: string): Partial<BasketItem> => (supplier ? { supplier, match: undefined, product: undefined } : { supplier: undefined });

function addItem(basket: Basket, p: ParsedItem): Basket {
  const old = basket.items.find((i) => i.key === p.key);
  if (!old) {
    const { key, name, department, quantity, unit, optional } = p;
    const supplier = basket.suppliers?.find((s) => s.departments.includes(department))?.name;
    return { ...basket, items: [...basket.items, { key, name, department, quantity, unit, optional, checked: false, ...(supplier && { supplier }) }] };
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
      case "product": return text(o.product?.id, 18) && /^\d+$/.test(o.product.id) && text(o.product.name, 300);
      case "place": return text(o.key, 500) && (o.supplier === null || text(o.supplier, 20));
      case "supplier": return isSupplier(o.supplier) && typeof o.on === "boolean";
      case "finish": return typeof o.carry === "boolean";
      default: return false;
    }
  });
  return ok ? (input as Op[]) : undefined;
}
