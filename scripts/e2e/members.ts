// Inviting to a list, joining, leaving, removing, and "מחק אותי".
import { createHash } from "node:crypto";
import { MULI } from "./kit.ts";
import type { Kit } from "./kit.ts";

export default async function members({ check, people, db, one }: Kit): Promise<void> {
  const [dana, yoav, noa, gil] = await people("דנה *כהן*", "יואב", "נועה", "גיל");
  const has = (keys: string[], ...wanted: string[]) => wanted.every((k) => keys.includes(k));
  const OFFICE = "חג במשרד", GAN = "יום הולדת בגן";
  const crowd = "(select account_id from users where phone_hash like 'e2e-%')";
  const code = (words: string) => createHash("sha256").update(words.split(" ")[1]!).digest("hex");
  try {
    await Promise.all([dana.say("חלב, לחם"), yoav.say("קמח, סוכר"), noa.say("תה"), gil.say("קפה")]);
    await Promise.all([dana, yoav, noa, gil].map((x) => x.openPage()));
    await dana.say(`רשימה חדשה: ${OFFICE}\nכוסות, צלחות`);
    await dana.tap("אדם אחד");
    const office = dana.listId;
    const [gan, parents] = [(await dana.change({ type: "create", name: GAN })).id, (await dana.change({ type: "create", name: "חג אצל ההורים" })).id];
    await noa.join(dana, GAN);
    let r: string, p;
    // ---------- Inviting and joining ----------
    const words = await dana.invite(OFFICE);
    check("invitation is a message to pass on", /^הצטרפות [A-Z2-9]{10}$/.test(words) && dana.replies.at(-1)!.includes(`https://wa.me/${MULI}?`) && dana.replies.at(-1)!.includes("דנה כהן") && dana.replies.at(-1)!.includes(OFFICE) && dana.replies.at(-2)!.includes("העבירו"), dana.replies.slice(-2));
    check("your own invitation does nothing", (await dana.say(words)).includes("אתם כבר ב״"));
    check("made-up code refused", (await yoav.say("הצטרפות ABCDEFGH23")).includes("כבר לא בתוקף"));
    r = await yoav.say(words);
    check("asks before joining", r.includes(`להצטרף לרשימה המשותפת ״${OFFICE}״, בהזמנה של דנה כהן`) && yoav.buttons.length === 2 && (await yoav.page(office)).status === 404, r);
    r = await yoav.tap("לא עכשיו");
    check("no changes nothing", r.includes("נשאר כמו שהיה") && (await yoav.page(office)).status === 404 && !("lists" in (await yoav.page()).basket), r);
    await yoav.say(words);
    r = await yoav.tap("להצטרף");
    check("joins, and sees only that list", r.includes("הצטרפתם") && r.includes("כוסות") && !r.includes("חלב") && yoav.listId === office, r);
    p = await yoav.page();
    check("joining leaves the private list alone", p.keys.join() === "קמח,סוכר" && p.basket.lists.map((l: any) => l.name).join() === `קניות שלי,${OFFICE}`, p.basket);
    r = await dana.say("הרשימה");
    check("the inviter hears about it", r.includes(`הצטרפו ל״${OFFICE}״: יואב`) && r.includes("ב״קניות שלי״") && !r.includes("קמח"), r);
    check("news is told once", !(await dana.say("הרשימה")).includes("יואב"));
    // ---------- Codes that ended, and a full list ----------
    let sent = await yoav.invite(OFFICE);
    check("everyone may invite, and it can be cancelled", sent !== "" && (await dana.say(`${OFFICE}: לבטל הזמנה`)).includes("ביטלתי") && (await noa.say(sent)).includes("כבר לא בתוקף"));
    sent = await yoav.invite(OFFICE);
    await noa.say(sent);
    await db.query("update invites set expires_at = now() where code_hash = $1", [code(sent)]);
    check("expired, even after the question", (await noa.tap("להצטרף")).includes("כבר לא בתוקף") && (await noa.say(sent)).includes("כבר לא בתוקף") && (await noa.page(office)).status === 404);
    const extra = async (from: number, to: number) => {
      for (let n = from; n <= to; n++) {
        const account = await one("insert into accounts default values returning id");
        await db.query("with u as (insert into users (account_id, phone_hash) values ($1, $2) returning id) insert into list_members (list_id, user_id) select $3, id from u", [account.id, `e2e-${n}`, office]);
      }
    };
    sent = await yoav.invite(OFFICE);
    await noa.say(sent);
    await extra(1, 23);
    check("a full list refuses", (await noa.tap("להצטרף")).includes("מלאה") && (await dana.say(`להזמין ל${OFFICE}`)).includes("אין מקום"));
    await dana.say(`מי ב${OFFICE}`);
    check("25 names still fit", dana.rows.length === 10 && dana.replies.at(-1)!.includes("25 מתוך 25"), dana.replies.at(-1));
    await db.query(`delete from accounts where id in ${crowd}`);
    // ---------- One link for everyone ----------
    await Promise.all([noa.say(sent), gil.say(sent)]);
    const both = await Promise.all([noa.tap("להצטרף"), gil.tap("להצטרף")]);
    check("one link lets everyone in, also together", both.every((x) => x.includes("הצטרפתם") && x.includes("כוסות")), both);
    await gil.say(`לעזוב את ${OFFICE}`);
    await gil.tap("לעזוב");
    const third = noa;
    // ---------- Removing ----------
    await third.say("למשרד: אננס");
    sent = await third.invite(OFFICE);
    r = await dana.say(`מי ב${OFFICE}`);
    check("the manager sees everyone", r.includes("3 מתוך 25") && r.includes("דנה כהן (אתם, ניהול)") && dana.rows.length === 2, [r, dana.rows]);
    r = await dana.say(dana.rows.find((x) => x.title === third.name)!.id);
    check("asks before removing", r.includes(third.name) && (await third.page(office)).status === 200, r);
    r = await dana.tap("להסיר");
    p = await third.page(office, [{ basketId: (await dana.page(office)).basket.id, type: "add", text: "פלישה" }]);
    check("removed from the page at once, and can't write", r.includes("הסרתי") && p.status === 404 && !(await dana.page(office)).keys.includes("פלישה") && (await dana.page(office)).keys.includes("אננס"), r);
    r = await third.say("הרשימה");
    check("told on their next message", r.includes("הוסרתם") && !r.includes("אננס") && !(await third.say("הרשימה")).includes("הוסרתם"), r);
    check("can't come back with their own invitation", (await third.say(sent)).includes("כבר לא בתוקף"));
    check("writing to it by name fails too", !(await third.say("לחג במשרד: פלישה")).includes("ב״חג במשרד״") && !(await dana.page(office)).keys.includes("פלישה"));
    await third.say("סל חדש");
    // ---------- Leaving and deleting ----------
    await yoav.say(`לעזוב את ${OFFICE}`);
    r = await yoav.tap("לעזוב");
    p = await yoav.page();
    check("leaving keeps the private list", r.includes("יצאתם") && (await yoav.page(office)).status === 404 && has(p.keys, "קמח", "סוכר") && !("lists" in p.basket), [r, p.keys]);
    r = await dana.say("תודה");
    check("the others hear, and the list stays", r.includes("כבר לא ברשימה") && (await dana.page(office)).keys.includes("כוסות"), r);
    check("a name is forgotten once nobody shares with them", (await yoav.row()).name === null);
    await dana.say("למחוק את רשימת חג אצל ההורים");
    r = await dana.tap("למחוק");
    check("deleted for good", r.includes("מחקתי את") && (await dana.page(parents)).status === 404 && !(await one("select 1 from lists where id = $1", parents)), r);
    check("deleting from the page tells the others", (await dana.change({ type: "delete", list: gan })).status === 200 && (await noa.page(gan)).status === 404 && (await noa.say("תודה")).includes(`״${GAN}״ נמחקה`));
    // ---------- Nine lists ----------
    for (let n = 1; n <= 8; n++) if ((await gil.change({ type: "create", name: `רשימה מספר ${n}` })).status !== 200) check(`list ${n}`, false);
    const more = await gil.change({ type: "create", name: "עוד אחת" });
    r = await gil.say("רשימה חדשה: עוד אחת");
    check("nine at most", more.error === "full" && r.includes("המקסימום") && (await gil.say("הרשימות שלי")) !== "" && gil.rows.length === 9, [more, r, gil.rows]);
    check("and no joining past that", (await gil.say(await dana.invite(OFFICE))).includes("המקסימום"));
    // ---------- "מחק אותי" ----------
    await yoav.say(await dana.invite(OFFICE));
    await yoav.say("כן");
    const before = await dana.row();
    r = await dana.say("מחק אותי");
    check("says shared lists stay", r.includes("יישארו לשאר החברים"), r);
    r = await dana.say("כן, למחוק");
    check("deletes only that person", r.includes("נשארו לשאר") && !(await dana.row()) && (await dana.page()).status === 401 && (await dana.page(office)).status === 401 && has((await yoav.page(office)).keys, "כוסות", "צלחות"), r);
    const left = await one("select (select count(*) from inbound_messages where user_id = $1) + (select count(*) from list_members where user_id = $1) + (select count(*) from invites where created_by = $1) + (select count(*) from basket_items where added_by = $1) + (select count(*) from baskets where account_id = $2) + (select count(*) from accounts where id = $2) as n", before.id, before.account_id);
    check("nothing about them is left", Number(left.n) === 0, left);
    r = await yoav.say(`מי ב${OFFICE}`);
    check("the next member manages", r.includes(`הניהול של ״${OFFICE}״ עבר אליכם`) && !r.includes("דנה") && (await yoav.page(office)).basket.list.mine, r);
    await yoav.say("כן, למחוק");
    check("the last one takes the list along", !(await one("select 1 from lists where id = $1", office)));
    check("a deleted person starts from zero", (await dana.say("היי")).includes("אני מלי"));
    const orphans = await one("select count(*)::int as n from lists where not exists (select 1 from list_members where list_id = lists.id)");
    check("no list is left without people", orphans.n === 0, orphans);
  } finally { await db.query(`delete from accounts where id in ${crowd}`); }
}
