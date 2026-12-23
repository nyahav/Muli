// Runs the real server against a stand-in for WhatsApp. Nothing leaves this computer.
// Needs the database and prices. Run: npm run e2e
import { spawn } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";

const PORT = 3999, SECRET = "e2e-secret", PHONE = "15550001111", hook = `http://localhost:${PORT}/api/wa/webhook`;
const replies: string[] = [];
let link = "", buttons: string[] = [];
const fake = createServer((req, res) => {
  let b = "";
  req.on("data", (d) => (b += d)).on("end", () => { 
    const m = JSON.parse(b);
    if (m.interactive?.type === "cta_url") link = m.interactive.action.parameters.url;
    buttons = m.interactive?.action.buttons?.map((x: { reply: { id: string } }) => x.reply.id) ?? [];
    replies.push(m.type === "interactive" ? m.interactive.body.text : m.text.body);
    res.end("{}");
  });
}).listen(3998);
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "apps/web", "-p", String(PORT)], {
  env: { ...process.env, WA_APP_SECRET: SECRET, WA_ACCESS_TOKEN: "fake", WA_PHONE_NUMBER_ID: "1", WA_VERIFY_TOKEN: "v",
    WA_API_BASE: "http://localhost:3998", PUBLIC_URL: `http://localhost:${PORT}`, MULI_WAIT_MS: "800" }, stdio: ["ignore", "pipe", "inherit"] });
let failed = 0;
const check = (name: string, ok: boolean, info?: unknown) => { console.log(ok ? "PASS" : "FAIL", name, ok ? "" : info); failed += ok ? 0 : 1; };
const post = (text: string | null, id: string = randomUUID(), secret = SECRET) => {
  const message = text?.startsWith("pick:") ? { id, from: PHONE, type: "interactive", interactive: { type: "button_reply", button_reply: { id: text, title: "x" } } }
    : text === null ? { id, from: PHONE, type: "audio" } : { id, from: PHONE, type: "text", text: { body: text } };
  const body = JSON.stringify({ entry: [{ changes: [{ value: { metadata: { phone_number_id: "1" }, messages: [message] } }] }] });
  return fetch(hook, { method: "POST", body, headers: { "x-hub-signature-256": "sha256=" + createHmac("sha256", secret).update(body).digest("hex") } });
};
const say = async (...texts: (string | null)[]) => {
  const n = replies.length;
  for (const t of texts) await post(t);
  for (let i = 0; i < 60 && replies.length === n; i++) await sleep(200);
  await sleep(1200);
  const got = replies.slice(n);
  console.log(`\n> ${texts.join(" | ")}\n${got.join("\n=====\n")}\n`);
  return got;
};
try {
  for (let i = 0; i < 60; i++) { if (await fetch(hook).then(() => true, () => false)) break; await sleep(500); }
  check("Meta handshake", (await (await fetch(`${hook}?hub.mode=subscribe&hub.verify_token=v&hub.challenge=42`)).text()) === "42");
  check("wrong handshake token refused", (await fetch(`${hook}?hub.mode=subscribe&hub.verify_token=x&hub.challenge=42`)).status === 403);
  check("forged message refused", (await post("חלב", "forged", "wrong")).status === 401);
  await say("מחק אותי", "כן, למחוק");
  let r = await say("חלב 2, ביצים ועגבניות");
  check("first message welcomes and lists", r.length === 1 && r[0]!.includes("אני מלי") && r[0]!.includes("3 פריטים") && r[0]!.includes("חלב × 2"), r);
  r = await say("לחם", "2 קילו מלפפונים", "חלב");
  check("burst gets one reply", r.length === 1 && r[0]!.includes("5 פריטים") && r[0]!.includes("כבר ברשימה: חלב"), r);
  const id = randomUUID(), n = replies.length;
  await post("במבה", id); await post("במבה", id); await sleep(2500);
  check("repeated webhook answered once", replies.length === n + 1, replies.slice(n));
  r = await say("תוריד את החלב");
  check("remove", r[0]!.includes("הורדתי: חלב") && r[0]!.includes("5 פריטים"), r);
  const site = `http://localhost:${PORT}`;
  const send = (path: string, body: object, cookie = "") =>
    fetch(site + path, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", cookie } });
  check("health", (await fetch(`${site}/api/health`)).status === 200);
  check("list needs a link", (await fetch(`${site}/api/basket`)).status === 401);
  check("made-up link refused", (await send("/api/session", { token: "a".repeat(22) })).status === 401);
  check("reply has a link button", /\/l#[\w-]{22}$/.test(link), link);
  const opened = await send("/api/session", { token: link.split("#")[1] });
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
  r = await say("הרשימה");
  check("WhatsApp shows page changes", r[0]!.includes("אורז × 2") && r[0]!.includes("כבר בעגלה: 1") && !r[0]!.includes("• לחם"), r);
  const next = await (await send("/api/basket", { ops: [{ basketId: basket.id, type: "finish", carry: true }] }, cookie)).json();
  check("finish carries what is left", next.id !== basket.id && next.items.length === 5, next);
  const milk = await fetch(`${site}/api/prices?q=${encodeURIComponent("חלב")}`, { headers: { cookie } });
  check("prices for the page", (await milk.json()).products.length > 0);
  r = await say("כמה עולה קוטג'?");
  check("real price", /קוטג.*₪/.test(r[0] ?? ""), r);
  r = await say("כמה עולה חלב");
  check("milk is not halva", !r[0]!.includes("חלבה"), r);
  r = await say("מחיר ביצים");
  check("eggs are not chocolate", !r[0]!.includes("קינדר"), r);
  r = await say("מחיר עגבניות");
  check("tomatoes by weight", r[0]!.includes("עגבניה:") && r[0]!.includes('לק"ג'), r);
  await say("מחיר אורז"); await say("כמה עולה שמן זית"); await say("מחיר במבה");
  r = await say("כמה עולה חד קרן");
  check("unknown product", r[0]!.includes("לא מצאתי"), r);
  r = await say(null);
  check("voice note", r[0]!.includes("רק טקסט"), r);
  r = await say("כמה יוצא?");
  check("basket total", /הסל שלך ביוחננוף אור יהודה: (בערך )?[\d.]+ ₪/.test(r[0]!) && !buttons.length, r);
  await say("חיתולים");
  r = await say("כמה יוצא");
  check("asks which product, with buttons", r[0]!.includes("חיתולים: איזה מהם?") && buttons.length === 3, r);
  r = await say(buttons[0]!.replace(/pick:\d+/, "pick:1"));
  check("can't answer for someone else's list", !r[0]!.includes("רשמתי") && buttons.length === 3, r);
  r = await say(buttons[0]!);
  check("answer is saved and priced", r[0]!.includes("חיתולים: רשמתי") && !r[0]!.includes("איזה מהם") && !buttons.length, r);
  await say("סל חדש", "חיתולים");
  r = await say("כמה יוצא");
  check("never asks the same thing twice", !r[0]!.includes("איזה מהם") && /: [\d.]+ ₪/.test(r[0]!), r);
  await say("מחק אותי");
  r = await say("כן, למחוק");
  check("deleted", r[0] === "מחקתי הכול.", r);
  check("deleting also ends the page session", (await fetch(`${site}/api/basket`, { headers: { cookie } })).status === 401);
} finally { server.kill(); fake.close(); }
console.log(failed ? `${failed} failed` : "All passed");
process.exit(failed ? 1 : 0);
