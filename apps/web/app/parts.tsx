// Shelf-label pieces shared by all the pages.
import Link from "next/link";

export const shekels = (n: number) => `${n.toFixed(2)}\u00a0₪`;

/** To the list, or one step back when there is something to do instead. Back points right in Hebrew. */
export function Back({ onClick }: { onClick?: () => void }) {
  const inside = <><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10h13M11 4.5l5.5 5.5-5.5 5.5" /></svg>חזרה</>;
  return onClick ? <button type="button" className="back" onClick={onClick}>{inside}</button> : <Link className="back" href="/l">{inside}</Link>;
}

export const Gear = () => <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8.6 2h2.8l.5 2.2 1.6.9 2.1-.7 1.4 2.4-1.6 1.5v1.8l1.6 1.5-1.4 2.4-2.1-.7-1.6.9-.5 2.2H8.6l-.5-2.2-1.6-.9-2.1.7L3 11.600l1.600-1.500V8.300L3 6.800l1.400-2.400 2.100.700 1.600-.9z" /><circle cx="10" cy="9.200" r="2.400" /></svg>;

export function PriceTag({ price, deal, about = false }: { price: number; deal?: boolean; about?: boolean }) {
  const [whole, agorot] = price.toFixed(2).split(".");
  return (
    <bdi dir="ltr" className={deal ? "tag deal" : "tag"} role="img" aria-label={`${about ? "בערך " : ""}${whole}.${agorot} ₪`}>
      {whole}<sup>{agorot}</sup><span className="shekel">₪</span>
    </bdi>
  );
}
