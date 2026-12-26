// What every topic shares: the real server, a stand-in for WhatsApp, and people with phones.
import { type ChildProcess, spawn } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import pg from "pg";

const PORT = 3999, SECRET = "e2e-secret";
export const site = `http://localhost:${PORT}`, MULI = "15550009999";
const phones = new Map<string, Person>(), owners = new Map<string, Person>(); // by number, and by message id

/** Receipts the stand-in has, by the code in their link. */
const receipts = new Map<string, any>();
export function giveReceipt(code: string, date: string, total: number, items: object[], more: object = {}): void {
  receipts.set(code, { id: randomUUID(), businessID: "048924d9-4eb1-47eb-8210-07e614beca6f", receiptType: "Purchase", createdDate: `${date}T18:30:00Z`, total, items,
    cashierName: "SECRET", loyaltyID: "SECRET", additionalData: [{ key: "SECRET", value: null }], payments: [{ lastDigits: "4242" }], tBranch: { internalID: "019" }, ...more });
}

/** The same at the other receipts company, where the link is "/1289/<code>". */
export function givePairzon(code: string, date: string, total: number, items: object[]): string {
  const id = randomUUID();
  receipts.set(code, { id, businessID: "6d331b2b-3993-4461-ad76-edd9fcf9b304", documentType: "receipt", createdDate: `${date}T18:19:07`, total, items, storeInternalID: "514",
    cashierName: "SECRET", loyaltyName: "SECRET", payments: [{ name: "SECRET" }], store: { phone: "SECRET" } });
  return id;
}

/** One person: a phone, a profile name, and a page of their own. */
export class Person {
  replies: string[] = []; buttons: { id: string; title: string }[] = []; rows: { id: string; title: string; description: string }[] = []; link = ""; cookie = "";
  /** The last message's buttons, menu or link, as WhatsApp got them. */
  sent: any;
  reads: { id: string; typing: boolean; at: number }[] = []; repliedAt = 0;
  /** What was said, for a failed check. */
  log: string[] = [];
  /** Messages WhatsApp would refuse, or that would look wrong in Hebrew. */
  wrong: string[] = [];
  number: string; name: string; db: pg.Client;
  constructor(number: string, name: string, db: pg.Client) { this.number = number; this.name = name; this.db = db; phones.set(number, this); }

  receive(m: any): void {
    const i = m.interactive, text: string = i?.body.text ?? m.text.body;
    this.repliedAt = Date.now();
    this.sent = i;
    if (i?.type === "cta_url") this.link = i.action.parameters.url;
    this.buttons = i?.action.buttons?.map((b: any) => b.reply) ?? [];
    this.rows = i?.action.sections?.[0].rows ?? [];
    if (/^[•*-] /m.test(text) || i && (text.length > 1024 || this.buttons.length > 3 || this.rows.length > 10 || this.buttons.some((b) => b.title.length > 20) || this.rows.some((r) => r.title.length > 24 || r.description.length > 72))) this.wrong.push(text);
    this.replies.push(text);
  }
  get ids(): string[] { return this.buttons.map((b) => b.id); }
  get listId(): string { return this.link.match(/\?list=(\d+)#/)?.[1] ?? ""; }

  /** What Meta sends us. Null is a voice note, and a button's id is a tap. */
  hook(text: string | null, id: string = randomUUID(), secret = SECRET): Promise<Response> {
    owners.set(id, this);
    const base = { id, from: this.number };
    const message = text === null ? { ...base, type: "audio" }
      : text.startsWith("menu:") ? { ...base, type: "interactive", interactive: { type: "list_reply", list_reply: { id: text, title: "x" } } }
      : /^(list|recipe|week|pick|usual):/.test(text) ? { ...base, type: "interactive", interactive: { type: "button_reply", button_reply: { id: text, title: "x" } } }
      : { ...base, type: "text", text: { body: text } };
    const value = { metadata: { phone_number_id: "1", display_phone_number: MULI }, contacts: [{ wa_id: this.number, profile: { name: this.name } }], messages: [message] };
    const body = JSON.stringify({ entry: [{ changes: [{ value }] }] });
    return fetch(`${site}/api/wa/webhook`, { method: "POST", body, headers: { "x-hub-signature-256": "sha256=" + createHmac("sha256", secret).update(body).digest("hex") } });
  }
  private async talk(texts: (string | null)[], answers: number): Promise<string[]> {
    const n = this.replies.length;
    for (const t of texts) await this.hook(t);
    for (let i = 0; i < 300 && this.replies.length < n + answers; i++) await sleep(50);
    if (texts.length > 1) await sleep(800); // several lines could wrongly get several answers
    const got = this.replies.slice(n);
    this.log.push(`[${this.name}] > ${texts.join(" | ")}\n${got.join("\n=====\n")}`);
    return got;
  }
  /** Sends these one after the other, and returns each answer. */
  send(...texts: (string | null)[]): Promise<string[]> { return this.talk(texts, 1); }
  /** Sends one, and returns everything Muli answered as one text. */
  async say(text: string, answers = 1): Promise<string> { return (await this.talk([text], answers)).join("\n=====\n"); }
  tap(title: string): Promise<string> { return this.say(this.buttons.find((b) => b.title === title)?.id ?? `no button "${title}"`); }

  async invite(list: string): Promise<string> { return decodeURIComponent((await this.say(`להזמין ל${list}`, 2)).match(/https:\/\/wa\.me\/\d+\?text=(\S+)/)?.[1] ?? ""); }
  async join(host: Person, list: string): Promise<void> {
    await this.say(await host.invite(list));
    await this.tap("להצטרף");
  }

  async openPage(): Promise<this> {
    await this.say("הרשימה");
    const r = await this.post("/api/session", { token: this.link.split("#")[1] });
    this.cookie = r.headers.get("set-cookie")?.split(";")[0] ?? "";
    return this;
  }
  get(path: string): Promise<Response> { return fetch(site + path, { headers: { cookie: this.cookie } }); }
  post(path: string, body: object): Promise<Response> { return fetch(site + path, { method: "POST", body: JSON.stringify(body), headers: { cookie: this.cookie, "content-type": "application/json" } }); }
  /** Their page of one list. An empty id is the private one. */
  async page(list = "", ops?: object[]) {
    const url = `/api/basket${list && `?list=${list}`}`, r = await (ops ? this.post(url, { ops }) : this.get(url));
    const basket = r.ok ? await r.json() : { items: [] };
    const item = (key: string) => basket.items.find((i: { key: string }) => i.key === key);
    return { status: r.status, basket, keys: basket.items.map((i: { key: string }) => i.key) as string[], item };
  }
  /** What the page does to the lists themselves. */
  async change(body: object): Promise<{ status: number; id: string; error?: string }> {
    const r = await this.post("/api/lists", body);
    return { status: r.status, ...(await r.json()) };
  }
  async recipes(): Promise<string[]> { return (await (await this.get("/api/recipes")).json()).own.map((x: any) => x.recipe.name); }
  async row() { return (await this.db.query("select id, account_id, name from users where phone_hash = $1", [createHmac("sha256", process.env.PHONE_HASH_KEY!).update(this.number).digest("hex")])).rows[0]; }
}

export interface Kit {
  site: string; db: pg.Client;
  check: (name: string, ok: boolean, info?: unknown) => void;
  /** New people, who never wrote to Muli. They are deleted when the topic ends. */
  people: <T extends string[]>(...names: T) => Promise<{ [K in keyof T]: Person }>;
  person: () => Promise<Person>;
  one: (sql: string, ...values: unknown[]) => Promise<any>;
}

/** Runs one topic, with phone numbers of its own, and prints only what failed. "all" prints every conversation. */
export async function run(name: string, place: number, topic: (kit: Kit) => Promise<void>, all: boolean): Promise<boolean> {
  const started = Date.now(), here: Person[] = [];
  let passed = 0, failed = 0;
  const check: Kit["check"] = (what, ok, info) => {
    if (ok) passed++; else failed++;
    if (!ok) console.log(`FAIL ${name}: ${what}`, info ?? "", "\n" + here.map((p) => p.log.slice(-2).join("\n")).join("\n"));
    else if (all) console.log(`PASS ${name}: ${what}`);
  };
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const people = async (...names: string[]) => {
    const added = names.map((n, i) => new Person(`1555000${String(place * 10 + here.length + i).padStart(4, "0")}`, n, db));
    here.push(...added);
    await Promise.all(added.map((p) => p.say("כן, למחוק")));
    return added;
  };
  try {
    await topic({ site, db, check, people: people as Kit["people"], person: async () => (await people("בדיקה"))[0]!, one: async (sql, ...values) => (await db.query(sql, values)).rows[0] });
  } catch (e) { check("ran to the end", false, e); }
  const wrong = here.flatMap((p) => p.wrong);
  check("every message fits WhatsApp's limits, without bullets", !wrong.length, wrong);
  await Promise.all(here.map((p) => p.say("כן, למחוק")));
  await db.end();
  if (all) console.log(here.map((p) => p.log.join("\n\n")).join("\n\n"));
  console.log(`${failed ? "FAIL" : "ok  "} ${name.padEnd(10)} ${passed} passed${failed ? `, ${failed} failed` : ""}, ${((Date.now() - started) / 1000).toFixed(0)}s`);
  return !failed;
}

/** Starts the real server against a stand-in for WhatsApp. Nothing leaves this computer. */
export async function start(): Promise<() => void> {
  const fake = createServer((req, res) => {
    const [, code] = req.url!.match(/^\/r\/(\w+)$/) ?? [], [, id] = req.url!.match(/^\/api\/receipts\/([\w-]+)$/) ?? [];
    if (code) { const r = receipts.get(code); res.writeHead(r ? 301 : 404, r && { location: `https://receipts.weezmo.com/cms.html?q=${r.id}&b=1` }).end(); return; }
    if (id) { res.end(`\uFEFF${JSON.stringify([...receipts.values()].filter((r) => r.id === id))}`); return; }
    const [, shop, short] = req.url!.match(/^\/(\d+)\/(\w+)$/) ?? [], [, doc] = req.url!.match(/^\/v1\.0\/documents\/([\w-]+)\?p=1289$/) ?? [];
    if (short) { const r = shop === "1289" ? receipts.get(short) : undefined; res.writeHead(r ? 302 : 500, r && { location: `https://public.pairzon.com/${r.businessID}.html?id=${r.id}&p=1289` }).end(); return; }
    if (doc) { const r = [...receipts.values()].find((r) => r.id === doc); res.writeHead(r ? 200 : 500).end(JSON.stringify(r ?? {})); return; }
    let b = "";
    req.on("data", (d) => (b += d)).on("end", () => {
      const m = JSON.parse(b);
      if (m.status === "read") owners.get(m.message_id)?.reads.push({ id: m.message_id, typing: m.typing_indicator?.type === "text", at: Date.now() });
      else phones.get(m.to)?.receive(m);
      res.end("{}");
    });
  }).listen(3998);
  const server: ChildProcess = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "apps/web", "-p", String(PORT)], {
    env: { ...process.env, WA_APP_SECRET: SECRET, WA_ACCESS_TOKEN: "fake", WA_PHONE_NUMBER_ID: "1", WA_VERIFY_TOKEN: "v",
      WA_API_BASE: "http://localhost:3998", MULI_RECEIPTS_BASE: "http://localhost:3998", PUBLIC_URL: `http://localhost:${PORT}`, MULI_WAIT_MS: "300" }, stdio: ["ignore", "pipe", "inherit"] });
  for (let i = 0; i < 60; i++) { if (await fetch(`${site}/api/wa/webhook`).then(() => true, () => false)) break; await sleep(500); }
  return () => { server.kill(); fake.close(); };
}
