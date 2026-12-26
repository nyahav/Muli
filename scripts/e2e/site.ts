// The landing page tells people what to write. Every one of those sentences has to work.
import { readFileSync } from "node:fs";
import type { Kit } from "./kit.ts";

export default async function site({ check, people, db }: Kit): Promise<void> {
  const page = readFileSync("apps/site/app/aisles.tsx", "utf8");
  const shown = [...page.matchAll(/me: true, (?:who: "(.+?)", )?text: "((?:[^"\\]|\\.)*)"/g), ...page.matchAll(/<Bubble me(?: who="(.+?)")? text="(.*?)"/g)]
    .map((m) => ({ who: m[1], text: m[2]!.replaceAll("\\n", "\n").replaceAll('\\"', '"') }));
  const [me, yoav, noa] = await people("דנה", "יואב", "נועה");
  const tried = new Set<string>();
  const say = async (text: string, expect: RegExp, by = me) => {
    tried.add(text);
    const r = await by.say(text, text.startsWith("להזמין") ? 2 : 1); // an invitation is a message of its own
    check(`"${text.replaceAll("\n", " / ")}"`, expect.test(r), r);
    return r;
  };
  await say('חלב 2, ביצים, עגבניות ו-2 קילו מלפפונים', /4 פריטים ברשימה:[\s\S]*מלפפונים, 2 ק"ג[\s\S]*חלב × 2/);
  await say("תוריד את הביצים", /3 פריטים/);
  await say("ביצים 12", /4 פריטים[\s\S]*ביצים × 12/);
  await say("כמה יוצא?", /הסל שלך ביוחננוף אור יהודה גדול: בערך [\d.]+ ₪/);
  await say("הגדרות", /המחירים אצלכם הם של \*יוחננוף/);
  await me.send("חיתולים", "כמה יוצא?");
  check("one question with buttons", me.ids.length === 3, me.ids);
  tried.add("בייביסיטר"); // the name on a button, which people tap
  await say("שקשוקה ל-2", /לקנות, 6 פריטים:[\s\S]*4 ביצים/);
  await say("יש ביצים ובצל", /4 פריטים/);
  await say("כן", /שקשוקה/);
  await say("תכנון שבועי", /התוכנית לשבוע:[\s\S]*לקנות/);
  await say("רביעי שקשוקה", /רביעי[^\n]*שקשוקה/);
  await say("מה אוכלים היום?", /./);
  await say("מבצעי היום", /% הנחה/);
  await say("מבצעים על קפה", /קפה/);
  await say("קונים ירקות אצל הירקן", /רשמתי: ירקות ופירות בירקן/);
  await say("רשימה לירקן", /ירקן[\s\S]*עגבניות/);
  await say("רשימה חדשה: על האש\nחלב, ביצים, קמח, סוכר", /פתחתי את ״על האש״/);
  await me.send("כן"); // one person for each product
  const invite = await say("להזמין לעל האש", /wa\.me/);
  const code = decodeURIComponent(invite.match(/text=(\S+)/)![1]!);
  for (const friend of [yoav, noa]) { await friend.send(code); await friend.send("כן"); }
  await say("על האש: ביצים", /נרשמתם ב״על האש״: ביצים/, yoav);
  // So the next one doesn't count as writing in the same second.
  await db.query("update item_claims c set claimed_at = claimed_at - interval '1 minute' from basket_items i join baskets b on b.id = i.basket_id where c.item_id = i.id and b.list_id = $1", [me.listId]);
  await say("על האש: ביצים, קמח", /נרשמתם ב״על האש״: קמח[\s\S]*כבר נתפס[\s\S]*ביצים \(יואב\)/, noa);
  await say("על האש", /ביצים - יואב[\s\S]*קמח - נועה/);
  const missed = shown.filter((s) => !tried.has(s.text));
  check("nothing on the site was left untried", missed.length === 0, missed);
}
