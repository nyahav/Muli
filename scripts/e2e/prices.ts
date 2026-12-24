// Prices, the total, choosing a product and the search.
import type { Kit } from "./kit.ts";

export default async function prices({ check, person, site }: Kit): Promise<void> {
  const me = await person();
  await me.send("2 קילו מלפפונים, ביצים, עגבניות, במבה, אורז 2");
  const { cookie } = await me.openPage();
  const send = (path: string, body: object) => me.post(path, body);
  let r: string[];
  const milk = await fetch(`${site}/api/prices?q=${encodeURIComponent("חלב")}`, { headers: { cookie } });
  check("prices for the page", (await milk.json()).products.length > 0);
  r = await me.send("כמה עולה קוטג'?");
  check("real price", /קוטג.*₪/.test(r[0] ?? ""), r);
  r = await me.send("כמה עולה חלב");
  check("milk is not halva", !r[0]!.includes("חלבה"), r);
  r = await me.send("מחיר ביצים");
  check("eggs are not chocolate", !r[0]!.includes("קינדר"), r);
  r = await me.send("מחיר עגבניות");
  check("tomatoes by weight", r[0]!.includes("עגבניה:") && r[0]!.includes('לק"ג'), r);
  await me.send("מחיר אורז"); await me.send("כמה עולה שמן זית"); await me.send("מחיר במבה");
  r = await me.send("כמה עולה חד קרן");
  check("unknown product", r[0]!.includes("לא מצאתי"), r);
  r = await me.send("כמה יוצא?");
  check("basket total", /הסל שלך ביוחננוף אור יהודה גדול: (בערך )?[\d.]+ ₪/.test(r[0]!) && !me.ids.length, r);
  await me.send("חיתולים");
  r = await me.send("כמה יוצא");
  check("asks which product, with buttons", r[0]!.includes("חיתולים: איזה מהם?") && me.ids.length === 3, r);
  r = await me.send(me.ids[0]!.replace(/pick:\d+/, "pick:1"));
  check("can't answer for someone else's list", !r[0]!.includes("רשמתי") && me.ids.length === 3, r);
  r = await me.send(me.ids[0]!);
  check("answer is saved and priced", r[0]!.includes("חיתולים: רשמתי") && !r[0]!.includes("איזה מהם") && !me.ids.length, r);
  await me.send("סל חדש", "חיתולים");
  r = await me.send("כמה יוצא");
  check("never asks the same thing twice", !r[0]!.includes("איזה מהם") && /: [\d.]+ ₪/.test(r[0]!), r);
  const open = await (await me.get("/api/basket")).json();
  const found = await (await fetch(`${site}/api/prices?all=1&q=${encodeURIComponent("חלב")}`, { headers: { cookie } })).json();
  const coconut = found.products.find((p: { name: string }) => p.name.includes("קוקוס")) ?? (await (await fetch(`${site}/api/prices?all=1&q=${encodeURIComponent("חלב קוקוס")}`, { headers: { cookie } })).json()).products[0];
  check("search finds many kinds of milk", found.count > 12 && found.products.length <= 40 && coconut?.name.includes("קוקוס"), found);
  const join = { type: "product", product: coconut, basketId: open.id };
  const b = await (await send("/api/basket", { ops: [join, join] })).json();
  check("a search result joins once, priced", b.items.filter((i: { product?: { id: string } }) => i.product?.id === coconut.id).length === 1, b);
}
