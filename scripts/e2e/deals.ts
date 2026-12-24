// Today's deals in chat and on their page.
import type { Kit } from "./kit.ts";

export default async function deals({ check, person, site }: Kit): Promise<void> {
  const me = await person();
  await me.send("קונים בשר בקצב");
  const { cookie } = await me.openPage();
  const send = (path: string, body: object) => me.post(path, body);
  let r: string[], b;
  r = await me.send("מבצעי היום");
  check("today's deals", (r[0]!.match(/% הנחה/g) ?? []).length === 5 && r[0]!.includes("במקום") && me.link.includes("/deals#"), r);
  r = await me.send("מבצעים על קפה");
  check("deals about one thing", r[0]!.includes("קפה") && r[0]!.includes("₪"), r);
  r = await me.send("מבצעים על חד קרן");
  check("no made-up deals", r[0]!.includes("לא מצאתי"), r);
  const deals = async (q = "") => (await fetch(`${site}/api/deals${q}`, { headers: { cookie } })).json();
  const all = await deals(), meat = await deals(`?department=${encodeURIComponent("בשר, עוף ודגים")}`);
  check("deals page", all.departments.length > 8 && all.deals.length > 20 && meat.deals.every((d: { department: string; off: number }) => d.department === "בשר, עוף ודגים" && d.off > 0 && d.off < 1), all.departments);
  const pick = meat.deals[0].products[0];
  check("deals need a session", (await fetch(`${site}/api/deals`)).status === 401);
  check("a deal joins the list", (await send("/api/deals", { productId: pick.id })).status === 200 && (await send("/api/deals", { productId: pick.id })).status === 200);
  check("a product that isn't there is refused", (await send("/api/deals", { productId: "999999999" })).status === 404);
  b = await (await fetch(`${site}/api/basket`, { headers: { cookie } })).json();
  const got = b.items.filter((i: { product?: { id: string } }) => i.product?.id === pick.id);
  check("once, in the deal's amount, at the supermarket", got.length === 1 && !got[0].supplier && got[0].quantity >= pick.promo.qty, b);
  const size = b.items.length;
  r = await me.send("כלום,מה המבצעים?");
  b = await (await fetch(`${site}/api/basket`, { headers: { cookie } })).json();
  check("a question isn't a grocery", r[0]!.includes("מבצעי היום") && b.items.length === size, r);
}
