import type { Product } from "./products.ts";

/** One promotion, with every product it covers. */
export interface Deal {
  id: string;
  name: string;
  department: string;
  /** 0.25 means a quarter less than this branch's own regular price. */
  off: number;
  /** Last day, as YYYY-MM-DD. */
  ends: string;
  isNew: boolean;
  /** The one sold most recently comes first. */
  products: Product[];
}

/** The chain's text carries notes for itself: "כנפית טרי 2קג ב35- רשתי". The price is already on the tag. */
export function tidyDealName(description: string, products: Product[]): string {
  const name = description
    .replace(/(^|\s)מבצע מועדון\s/g, " ")
    .replace(/\s*(?:רשתי|רשת|עפולה|א"י גדול|אור יהודה|אור)(?=\s|\+|$)/g, " ")
    .replace(/\s*(?:עד\s*\d+\s*(?:יח|ק)\S*).*$/, "")
    .replace(/\s\d+\s*(?:קג|ק"ג|יח|ק)?'?\s*ב\s*-?\s*\d+(?:\.\d+)?-?(?=\s|$)/g, " ")
    .replace(/\sב-?\d+(?:\.\d+)?-?(?=\s|$)/g, " ")
    .replace(/\s\d+\.\d0(?=\s|$)/g, " ")
    .replace(/\s*\d\s*\+\s*\d\s*(?:מתנה|חינם)?/g, " ").replace(/\s\d+% הנחה/g, " ").replace(/\s(?:ב|\+)\s*$/, "").replace(/\s+/g, " ").trim();
  const only = products.length === 1 ? products[0]!.name : "";
  return only.length > name.length || name.length < 3 ? products[0]!.name : name;
}

/** "2 ב-20 ₪", "2 ק״ג ב-130 ₪", or nothing for a plain lower price. */
export function promoText({ promo, weighted, price }: Product): string {
  if (!promo) return "";
  const money = (n: number) => `${(Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, "")} ₪`;
  const limit = promo.limit ? `, ${promo.limit === 1 ? "פעם אחת" : `עד ${promo.limit} פעמים`} בקנייה` : "";
  if (promo.qty === 1) return limit.slice(2);
  if (!weighted && Math.abs(promo.total - price * (promo.qty - 1)) < 0.01) return `${promo.qty - 1}+1 מתנה${limit}`;
  if (!weighted) return `${promo.qty} ב-${money(promo.total)}${limit}`;
  // The till allows a little less than the sign says: 1.9 kg counts as 2.
  const shown = promo.qty < 1 ? promo.qty : Math.ceil(promo.qty);
  return `${shown < 1 ? `${shown * 1000} גרם` : `${shown} ק"ג`} ב-${money((promo.total / promo.qty) * shown)}${limit}`;
}
