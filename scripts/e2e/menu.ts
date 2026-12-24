// The tappable menu, and the words that open a page.
import type { Kit } from "./kit.ts";

export default async function menu({ check, person }: Kit): Promise<void> {
  const me = await person();
  let r: string[];
  for (const [id, text, page] of [["list", "הרשימה ריקה", "/l#"], ["deals", "מבצעי היום", "/deals#"], ["recipes", "רעיונות להיום", "/recipes#"], ["week", "התוכנית לשבוע", ""], ["total", "הרשימה ריקה", "/l#"], ["lists", "הרשימות שלכם", ""], ["help", "מה אפשר לכתוב לי", ""]]) {
    me.link = "";
    r = await me.send(`menu:${id}`);
    check(`menu row ${id}`, r.length === 1 && r[0]!.includes(text!) && (page ? me.link.includes(page) : me.link === ""), [r, me.link]);
  }
  await me.send("לא עכשיו");
  for (const [word, page] of [["מבצעים", "/deals#"], ["הנחות", "/deals#"], ["מתכונים", "/recipes#"], ["היי מלי, מתכונים", "/recipes#"]]) {
    me.link = "";
    r = await me.send(word!);
    check(`"${word}" gives five and a link`, me.link.includes(page!) && (page === "/deals#" ? r[0]!.match(/% הנחה/g) : r[0]!.match(/^.+ ל-\d+(, בערך .*)?$/gm))?.length === 5 && me.sent.body.text.length <= 1024, [r, me.link]);
  }
}
