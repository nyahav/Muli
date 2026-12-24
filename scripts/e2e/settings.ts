// Choosing a chain and a branch, and that prices everywhere follow it.
import type { Kit } from "./kit.ts";

export default async function settings({ check, person, site }: Kit): Promise<void> {
  const me = await person(), other = await person();
  await me.send("חלב, קוטג, עגבניות");
  await other.send("חלב");
  const { cookie } = await me.openPage();
  const get = async (path: string) => (await fetch(`${site}${path}`, { headers: { cookie } })).json();
  let r: string[];
  me.link = "";
  r = await me.send("הגדרות");
  check('"הגדרות" gives the page', me.link.includes("/settings#") && r[0]!.includes("יוחננוף אור יהודה"), [r, me.link]);
  me.link = "";
  r = await me.send("menu:settings");
  check("and so does the menu", r.length === 1 && me.link.includes("/settings#"), [r, me.link]);
  check("the page opens", (await fetch(`${site}/settings`)).status === 200);

  const before = await get("/api/settings");
  const chain = (name: string) => before.chains.find((c: { name: string }) => c.name === name)?.branches ?? [];
  check("three chains with branches", before.chains.length === 3 && chain("יוחננוף").length > 40 && chain("רמי לוי").length > 90 && chain("אושר עד").length === 14, before.chains.map((c: { name: string; branches: object[] }) => [c.name, c.branches.length]));
  check("branches have names and places", chain("רמי לוי").filter((b: { name: string; place: string }) => b.name && b.place).length > 90 && !chain("יוחננוף").some((b: { name: string }) => /פיק ?אפ/.test(b.name)));
  check("the first shop is the one until now", before.shop.id === "7290803800003-019", before.shop);
  check("settings need a session", (await fetch(`${site}/api/settings`)).status === 401 && (await fetch(`${site}/api/settings`, { method: "POST", body: "{}" })).status === 401);
  for (const branch of ["7290058140886-999", "x", "", null, 5]) check(`refuses ${branch}`, [400, 404].includes((await me.post("/api/settings", { branch })).status));

  const milk = (b: { items: { name: string; product?: { id: string; name: string } }[] }) => b.items.find((i) => i.name === "חלב")?.product;
  const old = await get("/api/basket");
  await me.post("/api/basket", { ops: [{ id: crypto.randomUUID(), basketId: old.id, type: "choose", key: "חלב", product: (await get(`/api/prices?q=${encodeURIComponent("חלב תנובה 3%")}`)).products[0] }] });
  const chosen = milk(await get("/api/basket"));
  for (const [name, branches] of [["רמי לוי", chain("רמי לוי")], ["אושר עד", chain("אושר עד")]] as const) {
    const branch = branches[0].id;
    const saved = await me.post("/api/settings", { branch });
    check(`moves to ${name}`, saved.status === 200 && (await get("/api/settings")).shop.id === branch);
    const b = await get("/api/basket");
    check(`${name}: the list stays and is priced there`, b.shop.startsWith(name) && b.items.length === 3 && b.items.filter((i: { product?: object }) => i.product).length === 3 && milk(b)!.id !== chosen!.id, b);
    r = await me.send("כמה יוצא?");
    check(`${name}: the total says so`, r[0]!.includes(`הסל שלך ב${name}`), r);
    r = await me.send("כמה עולה קוטג");
    check(`${name}: a price says so`, r[0]!.includes(name) && r[0]!.includes("₪"), r);
    r = await me.send("מבצעי היום");
    check(`${name}: its own deals`, r[0]!.includes(name) && (r[0]!.match(/% הנחה/g) ?? []).length === 5, r);
    const deals = await get("/api/deals");
    check(`${name}: deals page`, deals.shop.startsWith(name) && deals.deals.length > 20 && !!deals.asOf, [deals.shop, deals.deals.length, deals.asOf]);
  }
  r = await other.send("כמה יוצא?");
  check("other people keep their own shop", r[0]!.includes("הסל שלך ביוחננוף"), r);
  await me.post("/api/settings", { branch: "7290803800003-019" });
  check("back home, the chosen product is still chosen", milk(await get("/api/basket"))?.id === chosen?.id, chosen);
}
