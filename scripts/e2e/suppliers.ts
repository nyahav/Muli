// Buying some things outside the supermarket.
import type { Kit } from "./kit.ts";

export default async function suppliers({ check, person, site }: Kit): Promise<void> {
  const me = await person();
  const { cookie } = await me.openPage();
  const send = (path: string, body: object) => me.post(path, body);
  let r: string[];
  await me.send("סל חדש", "עגבניות 3, חלב, חזה עוף");
  r = await me.send("כמה יוצא");
  const everything = Number(/([\d.]+) ₪/.exec(r[0]!)![1]);
  check("no suppliers, no trace of them", !r[0]!.includes("שקונים"), r);
  r = await me.send("אנחנו קונים ירקות ופירות אצל הירקן");
  check("supplier takes its department", r[0]!.includes("רשמתי: ירקות ופירות בירקן") && /\*ירקן\*\nעגבניות × 3/.test(r[0]!) && !r[0]!.includes("*ירקות ופירות*"), r);
  r = await me.send("כמה יוצא");
  check("the total is only the supermarket", r[0]!.includes("בלי מה שקונים בירקן") && Number(/([\d.]+) ₪/.exec(r[0]!)![1]) < everything, r);
  r = await me.send("רשימה לירקן");
  check("a clean list to pass on", r[0] === "🥕 *ירקן*\nעגבניות × 3", r);
  r = await me.send("שקשוקה ל-4");
  check("recipe price leaves the greengrocer out", r[0]!.includes("מה שקונים בירקן"), r);
  await me.send("לא");
  const open = await (await fetch(`${site}/api/basket`, { headers: { cookie } })).json();
  const change = async (...list: object[]) => (await send("/api/basket", { ops: list.map((o) => ({ ...o, basketId: open.id })) })).json();
  let b = await change({ type: "supplier", supplier: { name: "קצב", departments: ["בשר, עוף ודגים"] }, on: true }, { type: "place", key: "עגבניות", supplier: null });
  const where = (key: string) => b.items.find((i: { key: string }) => i.key === key);
  check("page adds a butcher and moves one item back", where("חזה עוף").supplier === "קצב" && !where("חזה עוף").product && !where("עגבניות").supplier && !!where("עגבניות").product, b);
  await me.send("סל חדש", "עגבניות, מלפפונים");
  await me.send("הכול בסופר");
  const early = (await (await fetch(`${site}/api/deals?department=${encodeURIComponent("בשר, עוף ודגים")}`, { headers: { cookie } })).json()).deals[3].products[0];
  await send("/api/deals", { productId: early.id });
  await me.send("קונים בשר בקצב", "קונים ירקות בירקן");
  b = await (await fetch(`${site}/api/basket`, { headers: { cookie } })).json();
  check("a supermarket deal stays there", b.items.some((i: { product?: { id: string }; supplier?: string }) => i.product?.id === early.id && !i.supplier), b);
  b = await (await fetch(`${site}/api/basket`, { headers: { cookie } })).json();
  check("remembers next time", !where("עגבניות").supplier && where("מלפפונים").supplier === "ירקן", b);
  r = await me.send("הכול בסופר");
  check("back to one store", r[0]!.includes("הכול בסופר") && r[0]!.includes("*ירקות ופירות*") && !r[0]!.includes("*ירקן*"), r);
}
