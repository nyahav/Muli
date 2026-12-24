// Friends on a shared list, each signing up for what they bring: "ביצים - יהב".
import type { Kit } from "./kit.ts";

export default async function signup({ check, people, db }: Kit): Promise<void> {
  const [dana, yoav, noa] = await people("דנה", "יואב", "נועה");
  const LIST = "על האש";
  await Promise.all([dana.openPage(), yoav.openPage(), noa.openPage()]);
  await dana.say(`רשימה חדשה: ${LIST}\nחלב, ביצים, קמח, סוכר, אורז`);
  let r = await dana.say("כן");
  const id = dana.listId, link = await dana.invite(LIST);
  const page = () => dana.page(id);
  const takers = async (key: string) => ((await page()).item(key)?.takers ?? []).map((t: { name: string }) => t.name).join("+");
  /** So the next one doesn't count as writing in the same second. */
  const later = () => db.query("update item_claims c set claimed_at = claimed_at - interval '1 minute' from basket_items i join baskets b on b.id = i.basket_id where c.item_id = i.id and b.list_id = $1", [id]);
  for (const x of [yoav, noa]) { await x.say(link); r = await x.tap("להצטרף"); }
  check("everyone who joins sees the whole list", ["חלב", "ביצים", "קמח", "סוכר", "אורז"].every((w) => r.includes(w)) && r.includes("השם שלכם יופיע"), r);
  r = await yoav.say(`${LIST}: ביצים`);
  check("writing a product signs you up", r.includes(`נרשמתם ב״${LIST}״: ביצים`) && /^ביצים - יואב$/m.test(r) && await takers("ביצים") === "יואב" && r.includes("ל-4 פריטים"), r);
  await later();
  r = await noa.say(`${LIST}: ביצים, קמח, סוכר`);
  check("several at once, and what is taken is said", r.includes("נרשמתם") && r.includes("קמח, סוכר") && r.includes(`כבר נתפס ב״${LIST}״: ביצים (יואב)`) && await takers("ביצים") === "יואב" && await takers("סוכר") === "נועה", r);
  r = await yoav.say(`${LIST}: ביצים 12, עוגה`);
  let p = await page();
  check("a member doesn't change the amount, and something new is only added", r.includes("אתם כבר רשומים: ביצים") && p.item("ביצים").quantity === 1 && !p.item("עוגה").takers, r);
  await dana.say(`${LIST}: ביצים 12`);
  p = await page();
  check("the manager does, without signing up", p.item("ביצים").quantity === 12 && await takers("ביצים") === "יואב");
  r = await yoav.say("אורז");
  check("without the list's name it is private, with a hint", r.includes("מחכה גם ב״על האש״") && (await yoav.page()).keys.includes("אורז") && await takers("אורז") === "", r);
  // ---------- In the same second ----------
  const together = await Promise.all([yoav.say(`${LIST}: חלב`), noa.say(`${LIST}: חלב`)]);
  check("two in the same second both get in", together.every((x) => x.includes("נרשמתם")) && (await takers("חלב")).split("+").length === 2, together);
  r = await dana.say("תודה");
  check("and the manager is told, once", r.includes("כמה אנשים נרשמו יחד ל״חלב״") && !(await dana.say("תודה")).includes("נרשמו יחד"), r);
  // ---------- Changing one's mind ----------
  r = await noa.say("להוריד אותי מהקמח");
  check("taking yourself off", r.includes("הורדתי אתכם מ: קמח") && await takers("קמח") === "" && await takers("סוכר") === "נועה", r);
  r = await yoav.say(`${LIST}: עד 2 אנשים`);
  check("only the manager sets how many", r.includes("רק מי שמנהל") && (await yoav.change({ type: "limit", list: id, limit: null })).status === 403, r);
  await dana.say(`${LIST}: עד 2 אנשים`);
  await later();
  r = await noa.say(`${LIST}: ביצים`);
  await later();
  check("up to the number they set", await takers("ביצים") === "יואב+נועה" && (await dana.say(`${LIST}: ביצים`)).includes("כבר נתפס"), r);
  check("or no limit, from the page", (await dana.change({ type: "limit", list: id, limit: null })).status === 200 && (await dana.say(`${LIST}: ביצים`)).includes("נרשמתם") && await takers("ביצים") === "יואב+נועה+דנה");
  // ---------- The page ----------
  await dana.change({ type: "limit", list: id, limit: 1 });
  const basketId = (await page()).basket.id;
  p = await yoav.page(id, [{ basketId, type: "claim", key: "קמח", on: true }]);
  check("a tap on the page signs up", p.item("קמח").takers[0].name === "יואב" && p.item("קמח").takers[0].me === true);
  await later();
  p = await noa.page(id, [{ basketId, type: "claim", key: "קמח", on: true }, { basketId, type: "add", text: "אורז" }]);
  check("the page says what is taken, and typing signs up too", p.basket.taken?.join() === "קמח (יואב)" && p.item("אורז").takers[0].name === "נועה" && p.item("קמח").takers.length === 1, p.basket);
  p = await yoav.page(id, [{ basketId, type: "claim", key: "קמח", on: false }]);
  check("and off again", !p.item("קמח").takers);
  // ---------- Leaving ----------
  await noa.say(`לעזוב את ${LIST}`);
  await noa.tap("לעזוב");
  check("whoever leaves frees what they had", await takers("סוכר") === "" && await takers("אורז") === "");
}
