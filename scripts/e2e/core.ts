// The most important things. Runs before every other topic.
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { Kit } from "./kit.ts";

export default async function core({ check, person, site }: Kit): Promise<void> {
  const me = await person();
  const hook = `${site}/api/wa/webhook`;
  check("Meta handshake", (await (await fetch(`${hook}?hub.mode=subscribe&hub.verify_token=v&hub.challenge=42`)).text()) === "42");
  check("wrong handshake token refused", (await fetch(`${hook}?hub.mode=subscribe&hub.verify_token=x&hub.challenge=42`)).status === 403);
  check("forged message refused", (await me.hook("חלב", "forged", "wrong")).status === 401);
  let r = await me.send("היי");
  const fits = () => me.sent.type === "list" && me.sent.action.button.length <= 20 && me.rows.length <= 10 && me.rows.every((x) => x.title.length <= 24 && x.description.length <= 72) && me.sent.body.text.length <= 1024;
  check("welcome explains and has a menu", r.length === 1 && r[0]!.includes("אני מלי") && ["רשימת קניות", "מבצעים", "מתכונים", "תפריט שבועי"].every((w) => r[0]!.includes(w)) && fits(), me.sent);
  r = await me.send("מה נשמע מלי?");
  check("greeting again", r[0]!.includes("שחזרתם") && fits(), r);
  await me.send("כן, למחוק");
  r = await me.send("היי, חלב 2, ביצים ועגבניות");
  check("first message welcomes and lists", r.length === 1 && r[0]!.includes("אני מלי") && r[0]!.includes("3 פריטים") && r[0]!.includes("חלב × 2") && r[0]!.includes("🥛 *חלב וביצים*"), r);
  r = await me.send("לחם", "2 קילו מלפפונים", "חלב");
  check("burst gets one reply", r.length === 1 && r[0]!.includes("5 פריטים") && r[0]!.includes("כבר ברשימה: חלב"), r);
  const id = randomUUID(), n = me.replies.length;
  await me.hook("במבה", id); await me.hook("במבה", id); await sleep(1800);
  check("a text shows typing before the answer", me.reads.some((x) => x.id === id && x.typing && x.at <= me.repliedAt), me.reads.at(-1));
  check("repeated webhook answered once", me.replies.length === n + 1, me.replies.slice(n));
  const tapAt = Date.now();
  await me.send("menu:list");
  check("a tap is answered without waiting", me.repliedAt - tapAt < 700 && me.reads.at(-1)?.typing === false, me.repliedAt - tapAt);
  r = await me.send("תוריד את החלב");
  check("remove", r[0]!.includes("הורדתי: חלב") && r[0]!.includes("5 פריטים"), r);
  const send = (path: string, body: object, cookie = "") =>
    fetch(site + path, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", cookie } });
  check("health", (await fetch(`${site}/api/health`)).status === 200);
  check("list needs a link", (await fetch(`${site}/api/basket`)).status === 401);
  check("made-up link refused", (await send("/api/session", { token: "a".repeat(22) })).status === 401);
  check("reply has a link button", /\/l#[\w-]{22}$/.test(me.link), me.link);
  const opened = await send("/api/session", { token: me.link.split("#")[1] });
  const setCookie = opened.headers.get("set-cookie") ?? "", cookie = setCookie.split(";")[0]!;
  check("link opens a protected session", opened.ok && /HttpOnly/i.test(setCookie) && /Secure/i.test(setCookie), setCookie);
  const basket = await (await fetch(`${site}/api/basket`, { headers: { cookie } })).json();
  check("page shows the WhatsApp list", basket.items.length === 5, basket);
  const ops = [{ basketId: basket.id, type: "check", key: "לחם", checked: true }, { basketId: basket.id, type: "add", text: "אורז 2" },
    { basketId: "0", type: "remove", key: "ביצים" }];
  await send("/api/basket", { ops }, cookie);
  const after = await (await send("/api/basket", { ops }, cookie)).json();
  check("page changes saved once", after.items.length === 6 && after.items.filter((i: { checked: boolean }) => i.checked).length === 1, after);
  check("bad change refused", (await send("/api/basket", { ops: [{ type: "remove" }] }, cookie)).status === 400);
  r = await me.send("הרשימה");
  check("WhatsApp shows page changes", r[0]!.includes("אורז × 2") && r[0]!.includes("כבר בעגלה: 1") && !/^לחם/m.test(r[0]!), r);
  const next = await (await send("/api/basket", { ops: [{ basketId: basket.id, type: "finish", carry: true }] }, cookie)).json();
  check("finish carries what is left", next.id !== basket.id && next.items.length === 5, next);
  r = await me.send("אני אחזור אליך מחר בבוקר עם תשובה");
  const calm = await (await fetch(`${site}/api/basket`, { headers: { cookie } })).json();
  check("a sentence it doesn't understand stays off the list", r[0]!.includes("לא בטוחה שהבנתי, אפשר לנסח אחרת?") && calm.items.length === 5, [r, calm.items]);
  r = await me.send(null);
  check("voice note", r[0]!.includes("רק טקסט"), r);
  r = await me.send("תורידי את הקפה");
  check("spoken to as a she", !r.join().includes("תורידי"), r);
  await me.send("מחקי אותי");
  r = await me.send("כן, למחוק");
  check("deleted", r[0] === "מחקתי הכול.", r);
  check("deleting also ends the page session", (await fetch(`${site}/api/basket`, { headers: { cookie } })).status === 401);
}
