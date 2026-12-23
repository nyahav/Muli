// Runs the real server against a stand-in for WhatsApp. Nothing leaves this computer.
// Needs the database and prices. Run: npm run e2e
import { spawn } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";

const PORT = 3999, SECRET = "e2e-secret", PHONE = "15550001111", hook = `http://localhost:${PORT}/api/wa/webhook`;
const replies: string[] = [];
const fake = createServer((req, res) => {
  let b = "";
  req.on("data", (d) => (b += d)).on("end", () => { replies.push(JSON.parse(b).text.body); res.end("{}"); });
}).listen(3998);
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "apps/web", "-p", String(PORT)], {
  env: { ...process.env, WA_APP_SECRET: SECRET, WA_ACCESS_TOKEN: "fake", WA_PHONE_NUMBER_ID: "1", WA_VERIFY_TOKEN: "v",
    WA_API_BASE: "http://localhost:3998", MULI_WAIT_MS: "800" }, stdio: ["ignore", "pipe", "inherit"] });
let failed = 0;
const check = (name: string, ok: boolean, info?: unknown) => { console.log(ok ? "PASS" : "FAIL", name, ok ? "" : info); failed += ok ? 0 : 1; };
const post = (text: string | null, id: string = randomUUID(), secret = SECRET) => {
  const message = text === null ? { id, from: PHONE, type: "audio" } : { id, from: PHONE, type: "text", text: { body: text } };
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
  check("first message welcomes and lists", r.length === 1 && r[0]!.includes("אני מולי") && r[0]!.includes("3 פריטים") && r[0]!.includes("חלב × 2"), r);
  r = await say("לחם", "2 קילו מלפפונים", "חלב");
  check("burst gets one reply", r.length === 1 && r[0]!.includes("5 פריטים") && r[0]!.includes("כבר ברשימה: חלב"), r);
  const id = randomUUID(), n = replies.length;
  await post("במבה", id); await post("במבה", id); await sleep(2500);
  check("repeated webhook answered once", replies.length === n + 1, replies.slice(n));
  r = await say("תוריד את החלב");
  check("remove", r[0]!.includes("הורדתי: חלב") && r[0]!.includes("5 פריטים"), r);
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
  await say("מחק אותי");
  r = await say("כן, למחוק");
  check("deleted", r[0] === "מחקתי הכול.", r);
} finally { server.kill(); fake.close(); }
console.log(failed ? `${failed} failed` : "All passed");
process.exit(failed ? 1 : 0);
