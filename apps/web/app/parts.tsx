// Shelf-label pieces shared by all the pages.
import Link from "next/link";

export const shekels = (n: number) => `${n.toFixed(2)}\u00a0₪`;

/** To the list, or one step back when there is something to do instead. Back points right in Hebrew. */
export function Back({ onClick }: { onClick?: () => void }) {
  const inside = <><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10h13M11 4.5l5.5 5.5-5.5 5.5" /></svg>חזרה</>;
  return onClick ? <button type="button" className="back" onClick={onClick}>{inside}</button> : <Link className="back" href="/l">{inside}</Link>;
}

export function PriceTag({ price, deal, about = false }: { price: number; deal?: boolean; about?: boolean }) {
  const [whole, agorot] = price.toFixed(2).split(".");
  return (
    <bdi dir="ltr" className={deal ? "tag deal" : "tag"} role="img" aria-label={`${about ? "בערך " : ""}${whole}.${agorot} ₪`}>
      {whole}<sup>{agorot}</sup><span className="shekel">₪</span>
    </bdi>
  );
}
