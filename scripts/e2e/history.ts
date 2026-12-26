// Receipts from their link, what is usually bought, and the page.
import { type Kit, givePairzon, giveReceipt } from "./kit.ts";

const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
const sms = (id: string) => `הגיעה אליך קבלה מיוחננוף, לצפייה: https://wee.ai/r/${id} בהתאם לתקנון https://tinyurl.com/aaaa`;
const COTTAGE = "7290000041445", TOFU = "7290003726516";

export default async function history({ check, people, one, site, db }: Kit): Promise<void> {
  const [me, other] = await people("דנה", "רון");
  const line = (name: string, itemCode: string, quantity = 1, total = 5.9, off?: string) => ({ name, itemCode, quantity, total, additionalData: off ? [{ key: "מבצע", value: off }] : [] });
  const basic = [line("קוטג תנובה גביע 250", COTTAGE), line("קוטג תנובה גביע 250", COTTAGE), line("עגבניה", "725", 0.95, 4.65), line("שקית גופיה יוחננוף", "34560", 1, 0.1)];
  giveReceipt("histone1", day(44), 26.55, [...basic, line("אטריות ביצים רחבות", "7290117035191", 1, 11.9, "-1.90")]);
  giveReceipt("histtwo2", day(30), 33.45, [...basic, line("טופו קשה משפחתי 500", TOFU, 1, 16.9)]);
  giveReceipt("histtri3", day(16), 33.45, [...basic, line("טופו קשה משפחתי 500", TOFU, 1, 16.9)]);
  giveReceipt("histback", day(3), 5, basic, { receiptType: "Refund" });
  giveReceipt("histshoe", day(3), 500, basic, { businessID: "aaaaaaaa-0000-0000-0000-000000000000" });

  let r = await me.say("הקבועים שלי");
  check("nothing is made up before there is history", r.includes("3 קניות") && r.includes("SMS") && !me.buttons.length, r);
  await me.say("הרשימה"); const before = me.link;
  r = await me.say(sms("histone1"));
  check("a receipt is kept, not put on the list", r.includes("שמרתי את הקבלה") && r.includes("5 פריטים") && r.includes("26.55 ₪") && me.link.includes("/history#") && me.link !== before, r);
  check("only what is needed is said to be kept", r.includes("בלי שם"), r);
  const { id: userId, account_id: account } = await me.row();
  const body = (await one("select string_agg(body, ' ') as all from inbound_messages where user_id = $1", userId)).all;
  check("the link isn't kept", !body.includes("wee.ai") && body.includes("[קבלה]"), body);
  const kept = JSON.stringify([(await db.query("select * from receipts r where account_id = $1", [account])).rows, (await db.query("select i.* from receipt_items i join receipts r on r.id = i.receipt_id where account_id = $1", [account])).rows]);
  check("nor anything personal", !/SECRET|histone1|4242/.test(kept), kept);
  check("a discount is taken off its line", (await one("select paid::float8 from receipt_items i join receipts r on r.id = i.receipt_id where account_id = $1 and item_code = '7290117035191'", account)).paid === 10);
  r = await me.say(sms("histone1"));
  check("the same receipt counts once", r.includes("כבר שמורה") && Number((await one("select count(*) from receipts where account_id = $1", account)).count) === 1, r);
  for (const [id, said] of [["histback", "לא קבלה של קנייה"], ["histshoe", "לא מכירה קבלות מהחנות"], ["histnone", "לא מוביל לקבלה"]]) { r = await me.say(sms(id!)); check(`${id} is refused politely`, r.includes(said!), r); }
  r = await me.say("קבלה מ-שופרסל https://example.com/r/1");
  check("another company's receipt is not a grocery", r.includes("עוד לא יודעת") && !r.includes("סידרתי"), r);

  r = await me.say(`${sms("histtwo2")}\n${sms("histtri3")}`);
  check("two at once, and now something is known", r.includes("שמרתי 2 קבלות") && r.includes("בדרך כלל: ") && r.includes("קוטג") && r.includes("עגבניות"), r);
  check("the usual product is remembered", (await one("select c.item_code from preferences p join chain_items c on c.id = p.chain_item_id where account_id = $1 and item_key = 'קוטג'", account))?.item_code === COTTAGE);
  await me.send("עגבניות");
  r = await me.say("הקבועים שלי");
  check("suggests what isn't waiting yet, and no bags", r.includes("קוטג") && r.includes("טופו") && !r.includes("עגבניות") && !r.includes("שקית") && !r.includes("נודלס") && me.buttons.length === 2, r);
  await me.tap("לא עכשיו");
  await me.openPage();
  check("nothing joins without a yes", (await me.page()).keys.join() === "עגבניות");
  await me.say("הקבועים שלי");
  r = await me.tap(me.buttons[0]!.title);
  let p = await me.page();
  check("one tap adds them, in the usual amount", r.includes("הוספתי 2 פריטים") && p.item("קוטג")?.quantity === 2 && p.basket.items.length === 3 && p.basket.items.some((i: any) => i.product?.name.includes("טופו")), [r, p.basket.items]);
  r = await me.say("הקבועים שלי");
  check("then there is nothing more to add", r.includes("אין כרגע מה להוסיף"), r);
  r = await me.say("סל חדש");
  check("a new basket can start from the usual", r.includes("הסל סגור") && r.includes("קוטג") && me.buttons.length === 2, r);

  const tiv = givePairzon("tivtaam1", day(3), 52, [{ code: "4412784", name: "עגבניות", quantity: 2, total: 19.8, is_weight: true, additionalInfo: [] }, { code: "99982525", name: "קופון 25 ש&quot;ח", quantity: 1, total: 0.1, additionalInfo: [{ key: "זיכוי", value: "-0.06" }] }, { code: "9966", name: "משלוח אינטרנט", quantity: 1, total: 35.16, additionalInfo: [] }]);
  r = await other.say("לפתיחת החשבנית לחץ: https://public.pairzon.com/1289/tivtaam1 מדיניות: https://www.tivtaam.co.il/policies");
  check("a receipt from טיב טעם", r.includes("שמרתי את הקבלה") && r.includes("52"), r);
  r = await other.say(`https://public.pairzon.com/6d331b2b-3993-4461-ad76-edd9fcf9b304.html?id=${tiv}&p=1289`);
  check("its long link is the same receipt", r.includes("כבר שמורה"), r);
  check("a wrong link there", (await other.say("https://public.pairzon.com/1289/nothing99")).includes("לא מוביל לקבלה"));
  await other.openPage();
  const theirs = (await (await other.get("/api/history")).json()).receipts;
  check("weighed, and with the shop's name", theirs.length === 1 && theirs[0].shop === "טיב טעם" && theirs[0].items[0].weighted && theirs[0].items[1].name === 'קופון 25 ש"ח' && !JSON.stringify(theirs).includes("SECRET"), theirs);
  const theirMail = (await one("select string_agg(body, ' ') as all from inbound_messages where user_id = $1", (await other.row()).id)).all;
  check("nor is that link kept", !theirMail.includes("pairzon"), theirMail);
  await other.post("/api/history", { type: "delete", id: theirs[0].id });
  check("shops without prices aren't offered in the settings", !JSON.stringify(await (await me.get("/api/settings")).json()).includes("טיב טעם"));

  const get = async (who = me) => (await who.get("/api/history")).json(), post = (body: object, who = me) => who.post("/api/history", body);
  let h = await get();
  check("the page: receipts, usual things and months", h.receipts.length === 3 && h.receipts[0].total === 33.45 && h.receipts[0].shop.includes("אור יהודה") && h.regulars.length === 3 && h.months.reduce((s: number, m: any) => s + m.count, 0) === 3, h);
  check("the page needs a session", (await fetch(`${site}/api/history`)).status === 401 && (await fetch(`${site}/api/history`, { method: "POST" })).status === 401);
  h = await (await post({ type: "hide", key: "קוטג", on: true })).json();
  r = await me.say("הקבועים שלי");
  check("not usual means not suggested", h.regulars.find((x: any) => x.key === "קוטג").hidden && !h.suggested.includes("קוטג") && !r.includes("קוטג"), [h.regulars, r]);
  await post({ type: "hide", key: "קוטג", on: false });
  h = await (await post({ type: "add", keys: ["קוטג"] })).json();
  p = await me.page();
  check("adding one from the page", h.regulars.find((x: any) => x.key === "קוטג").onList && p.keys.join() === "קוטג", [h.regulars, p.keys]);
  check("bad requests are refused", (await post({ type: "delete", id: "1; drop" })).status === 400 && (await post({ type: "add", keys: "קוטג" })).status === 400);

  await other.openPage();
  await post({ type: "delete", id: h.receipts[0].id }, other);
  check("nobody else sees or deletes them", (await get(other)).receipts.length === 0 && (await get()).receipts.length === 3);
  h = await (await post({ type: "delete", id: h.receipts[0].id })).json();
  check("a deleted receipt is gone, also from the usual", h.receipts.length === 2 && h.trips === 2 && !h.regulars.length, h);

  await me.say("רשימה חדשה: בית");
  await me.say(sms("histtri3"));
  r = await me.say("בית: הקבועים");
  await me.tap(me.buttons[0]?.title ?? "");
  await me.say("בית");
  p = await me.page(me.listId);
  check("the usual can join a shared list", r.includes("להוסיף ל״בית״") && p.keys.includes("קוטג"), [r, p.keys]);
  await me.say("כן, למחוק");
  check("deleting a person deletes their receipts", Number((await one("select count(*) from receipts where account_id = $1", account)).count) === 0);
}
