// Shelf-label pieces shared by the list and the recipes.

export const shekels = (n: number) => `${n.toFixed(2)}\u00a0₪`;

export function PriceTag({ price, deal, about = false }: { price: number; deal?: boolean; about?: boolean }) {
  const [whole, agorot] = price.toFixed(2).split(".");
  return (
    <bdi dir="ltr" className={deal ? "tag deal" : "tag"} role="img" aria-label={`${about ? "בערך " : ""}${whole}.${agorot} ₪`}>
      {whole}<sup>{agorot}</sup><span className="shekel">₪</span>
    </bdi>
  );
}
