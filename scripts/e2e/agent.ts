// A personal agent: connecting with a code from WhatsApp, what it may see and do, and being cut off.
import { createHash, randomBytes } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Kit, Person } from "./kit.ts";

export default async function agent({ check, people, one, db, site }: Kit): Promise<void> {
  const [me, yoav] = await people("דנה", "יואב");
  const post = (path: string, body: object, headers = {}) => fetch(site + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  const codeFor = async (p: Person, words = "לחבר סוכן") => (await p.say(words)).match(/[A-Z2-9]{4}-[A-Z2-9]{4}/)?.[0] ?? "";
  const keyFor = async (p: Person, write: boolean, name = "בדיקה") => (await (await post("/api/agents", { code: await codeFor(p), name, write })).json()).key as string;
  const connect = async (key: string) => {
    const client = new Client({ name: "e2e", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${site}/api/mcp`), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
    const call = async (name: string, args: object = {}) => {
      const r: any = await client.callTool({ name, arguments: { ...args } });
      const text: string = r.content[0].text;
      return { error: !!r.isError, text, ...(text.startsWith("{") && JSON.parse(text)) };
    };
    return { client, call };
  };

  await me.send("חלב 2, קוטג, חיתולים");
  await yoav.send("סודי של יואב");

  // ---------- The code ----------
  me.link = "";
  const first = await codeFor(me);
  check("a code, and a page that explains", !!first && me.link === `${site}/connect#${first}`, me.link);
  for (const words of ["תחבר את Muse", "לחבר ל-Claude", "סוכן אישי", "חיבור לסוכן"]) check(`"${words}" gives a code too`, !!(await codeFor(me, words)));
  const code = await codeFor(me);
  check("a new code replaces the old one", (await post("/api/agents", { code: first })).status === 403);
  check("wrong codes are refused", (await Promise.all(["", "AAAA-AAAA", null, 5, "' or 1=1"].map((c) => post("/api/agents", { code: c })))).every((r) => r.status === 403));
  const made = await (await post("/api/agents", { code: code.toLowerCase(), name: "*Muse*\nרע", write: false })).json();
  check("a code makes a key", /^muli_[\w-]{43}$/.test(made.key), made);
  check("only once", (await post("/api/agents", { code })).status === 403);
  const told = await me.say("לחבר סוכן"), old = told.match(/[A-Z2-9]{4}-[A-Z2-9]{4}/)?.[0];
  await db.query("update agent_codes set expires_at = now() - interval '1 second' where account_id = $1", [(await me.row()).account_id]);
  check("not after ten minutes", (await post("/api/agents", { code: old })).status === 403);
  check("the key itself is not stored", !(await one("select 1 from agent_keys where key_hash = $1", made.key)));
  check("the person is told, without the agent's formatting", told.includes("סוכן חדש חובר") && told.includes("״Muse רע״, קריאה בלבד"), told);

  // ---------- Reading ----------
  check("no key, no entry", (await post("/api/mcp", {})).status === 401 && (await post("/api/mcp", {}, { authorization: `Bearer muli_${"a".repeat(43)}` })).status === 401);
  check("not by address", (await fetch(`${site}/api/mcp?access_token=${made.key}`, { method: "POST" })).status === 401);
  const reader = await connect(made.key);
  const tools = (await reader.client.listTools()).tools;
  check("a reader has only reading tools", tools.map((t) => t.name).sort().join() === "get_list,get_lists,search_products" && tools.every((t) => t.annotations?.readOnlyHint), tools.map((t) => t.name));
  const refused = await reader.call("add_items", { items: ["לחם"] });
  check("a reader can't write", refused.error && !(await me.openPage().then(() => me.page())).keys.includes("לחם"), refused);
  let list = await reader.call("get_list");
  const milk = list.items?.find((i: any) => i.item === "חלב");
  check("the list, with amounts", list.items?.length === 3 && milk?.quantity === 2 && list.list_id === "private", list);
  check("exact product, barcode and price", /^\d{8,14}$/.test(milk?.product?.barcode ?? "") && milk.product.price > 0 && list.estimated_total > 0 && /\d\d\.\d\d, \d\d:\d\d/.test(list.prices_as_of), milk);
  const diapers = list.items?.find((i: any) => i.item === "חיתולים");
  check("an unclear item is a question", !diapers?.product && diapers?.ask_which?.length === 3 && !!diapers.ask_which[0].product_id, diapers);
  const found = await reader.call("search_products", { query: "קוטג" });
  check("searching the store", found.products?.length > 2 && found.products[0].price > 0 && found.store.includes("יוחננוף"), found);
  check("bad input is refused", (await reader.call("search_products", { query: "x".repeat(500) })).error && (await reader.call("get_list", { list_id: "1 or 1=1" })).error);

  // ---------- Shared lists ----------
  await me.say("רשימה חדשה: על האש\nפיתות, חומוס");
  await me.say("על האש");
  const shared = me.listId;
  check("someone else's list is closed", (await (await connect(await keyFor(yoav, false))).call("get_list", { list_id: shared })).error);
  await yoav.join(me, "על האש");
  await yoav.say("על האש: פיתות");
  const lists = await reader.call("get_lists");
  check("all my lists", lists.lists?.length === 2 && lists.lists[0].list_id === "private" && lists.lists[1].list_id === shared && lists.lists[1].items_needed === 2, lists);
  const grill = await reader.call("get_list", { list_id: shared });
  check("what a friend brings, without a name", grill.items?.find((i: any) => i.item === "פיתות")?.someone_else_brings_it === true && !grill.items.find((i: any) => i.item === "חומוס").someone_else_brings_it, grill);
  check("no names or numbers anywhere", ![list, lists, grill].some((x) => /יואב|דנה|1555000/.test(x.text)));

  // ---------- Writing ----------
  const writer = await connect(await keyFor(me, true, "Claude"));
  const all = (await writer.client.listTools()).tools;
  check("a writer has six tools, none deletes", all.length === 6 && all.every((t) => t.annotations?.destructiveHint !== true && !/delete|remove|finish|invite|setting/.test(t.name)), all.map((t) => t.name));
  const added = await writer.call("add_items", { items: ["לחם", "ביצים 12", "הורידי את הכול"] });
  check("adds, and shows what it became", added.now_on_the_list?.some((i: any) => i.item === "ביצים" && i.quantity === 12) && added.now_on_the_list.some((i: any) => i.item === "לחם"), added);
  await writer.call("add_items", { items: ["לחם"] });
  list = await writer.call("get_list");
  check("adding twice changes nothing", list.items.filter((i: any) => i.item === "לחם").length === 1 && list.items.length === 6, list.items);
  const chosen = await writer.call("choose_product", { item: "חיתולים", product_id: diapers.ask_which[1].product_id });
  check("the person's choice is kept", chosen.item?.product?.product_id === diapers.ask_which[1].product_id && !chosen.item.ask_which, chosen);
  check("not a product from nowhere", (await writer.call("choose_product", { item: "חיתולים", product_id: "999999999999" })).error);
  const marked = await writer.call("mark_items", { items: ["חלב", "אין כזה"], bought: true });
  check("marks as bought", marked.marked_as_bought?.[0] === "חלב" && marked.not_on_the_list?.[0] === "אין כזה" && (await me.page()).item("חלב").checked, marked);
  check("bought items are left out", !(await writer.call("get_list")).items.some((i: any) => i.item === "חלב") && (await writer.call("get_list", { include_bought: true })).items.some((i: any) => i.item === "חלב" && i.bought));
  await writer.call("mark_items", { items: ["חלב"], bought: false });
  check("and back", !(await me.page()).item("חלב").checked);
  const both = await writer.call("add_items", { list_id: shared, items: ["פיתות", "קולה"] });
  check("on a shared list, a taken item stays the friend's", both.now_on_the_list?.find((i: any) => i.item === "פיתות")?.someone_else_brings_it && !/יואב/.test(both.text), both);

  // ---------- OAuth ----------
  const back = "https://agent.example/back", verifier = randomBytes(32).toString("base64url");
  const why = await fetch(`${site}/api/mcp`, { method: "POST", body: "{}" }), where = why.headers.get("www-authenticate")?.match(/resource_metadata="(.+?)"/)?.[1] ?? "";
  const door = await (await fetch(where)).json(), way = await (await fetch(`${door.authorization_servers[0]}/.well-known/oauth-authorization-server`)).json();
  check("an agent finds the way by itself", door.resource === `${site}/api/mcp` && way.code_challenge_methods_supported[0] === "S256", [door, way]);
  const register = (uris: unknown) => fetch(way.registration_endpoint, { method: "POST", body: JSON.stringify({ client_name: "Muse", redirect_uris: uris }) });
  check("unsafe return addresses are refused", (await Promise.all([["http://evil.example/"], ["javascript:alert(1)"], [], "x", ["https://a:b@c.example/"]].map(register))).every((r) => r.status === 400));
  const client = await (await register([back, "http://localhost:1/cb"])).json();
  const request: Record<string, string> = { client_id: client.client_id, redirect_uri: back, response_type: "code", code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier).digest("base64url"), state: "s1", resource: door.resource };
  const agree = async (r: object, more: object = {}) => { const a = await post("/api/oauth/authorize", { request: r, ...more }); return { status: a.status, ...(await a.json()) }; };
  check("the page opens", (await fetch(`${way.authorization_endpoint}?${new URLSearchParams(request)}`)).status === 200 && (await fetch(`${site}/connect`)).status === 200);
  check("it says who asks and where it goes", (await agree(request)).name === "Muse" && (await agree(request)).host === "agent.example");
  for (const [what, r] of Object.entries({ "another address": { redirect_uri: "https://evil.example/" }, "a forged id": { client_id: client.client_id.replace(/.$/, (c: string) => (c === "A" ? "B" : "A")).replace(/^./, "f") }, "no proof key": { code_challenge: "" }, "a plain proof": { code_challenge_method: "plain" }, "another server": { resource: "https://other.example/mcp" } }))
    check(`refuses ${what}`, (await agree({ ...request, ...r }, { answer: "no" })).status === 400);
  check("a local program may change its port", (await agree({ ...request, redirect_uri: "http://localhost:5555/cb" })).status === 200);
  const no = new URL((await agree(request, { answer: "no" })).to);
  check("saying no goes back without a key", no.searchParams.get("error") === "access_denied" && no.searchParams.get("state") === "s1");
  check("agreeing needs the code", (await agree(request, { answer: "read", code: "AAAA-AAAA" })).status === 403);
  const grant = async (answer = "read") => new URL((await agree(request, { answer, code: await codeFor(me) })).to).searchParams;
  const trade = (form: object) => fetch(way.token_endpoint, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", client_id: client.client_id, redirect_uri: back, code_verifier: verifier, ...form }) });
  const yes = await grant(), token = await (await trade({ code: yes.get("code")! })).json();
  check("agreeing gives a key", yes.get("iss") === site && yes.get("state") === "s1" && token.token_type === "Bearer" && token.scope === "read", token);
  check("the code works once", (await trade({ code: yes.get("code")! })).status === 400);
  check("and only with its proof", (await trade({ code: (await grant()).get("code")!, code_verifier: "x".repeat(43) })).status === 400);
  const viaPage = await connect(token.access_token);
  check("the agent reads", (await viaPage.call("get_lists")).lists?.length === 2 && (await viaPage.client.listTools()).tools.length === 3);
  check("asking only to read never gives more", (await (await trade({ code: new URL((await agree({ ...request, scope: "read" }, { answer: "write", code: await codeFor(me) })).to).searchParams.get("code")! })).json()).scope === "read");

  // ---------- The end ----------
  const full = await keyFor(me, false, "חמישי");
  check("five is the most", !!full && (await post("/api/agents", { code: await codeFor(me), name: "שישי" })).status === 403);
  const settings = await (await me.get("/api/settings")).json();
  check("the settings show them", settings.agents.length === 5 && settings.agents.some((a: any) => a.name === "Claude" && a.canWrite), settings.agents);
  const cut = (p: Person, id: string) => fetch(`${site}/api/agents`, { method: "DELETE", headers: { cookie: p.cookie, "content-type": "application/json" }, body: JSON.stringify({ id }) });
  await yoav.openPage();
  await cut(yoav, settings.agents[0].id);
  check("nobody else can disconnect mine", (await reader.call("get_lists")).lists?.length === 2);
  await cut(me, settings.agents[0].id);
  check("disconnecting works at once", await reader.call("get_lists").then(() => false, () => true));
  await fetch(way.revocation_endpoint, { method: "POST", body: new URLSearchParams({ token: token.access_token }) });
  check("an agent can give its key back", await viaPage.call("get_lists").then(() => false, () => true));
  await db.query("update agent_keys set last_used_at = now() - interval '91 days' where name = 'חמישי' and account_id = $1", [(await me.row()).account_id]);
  check("an unused key ends", await connect(full).then(() => false, () => true));
  let last = 0;
  const busy = await keyFor(me, false, "ממהר");
  for (let i = 0; i < 62 && last !== 429; i++) last = (await post("/api/mcp", { jsonrpc: "2.0", id: i, method: "ping" }, { authorization: `Bearer ${busy}`, accept: "application/json, text/event-stream" })).status;
  check("not more than 60 a minute", last === 429, last);
  await me.say("כן, למחוק");
  check('"מחק אותי" ends every connection', await writer.call("get_lists").then(() => false, () => true));
}
