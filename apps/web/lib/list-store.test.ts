import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { type Basket, applyOp, readOps } from "@muli/core";
import { createListStore } from "./list-store.ts";

let disk: Record<string, string>, server: Basket, online: boolean, loseReply: boolean, status: number;
beforeEach(() => {
  disk = {}; server = { id: "1", items: [] }; online = true; loseReply = false; status = 200;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: Object.setPrototypeOf(disk, {
    getItem: (k: string) => disk[k] ?? null, setItem: (k: string, v: string) => void (disk[k] = v), removeItem: (k: string) => void delete disk[k] }) });
  globalThis.fetch = async (_url, init) => {
    if (!online) throw new TypeError("no network");
    if (status !== 200) return new Response("{}", { status });
    for (const op of init?.method === "POST" ? readOps(JSON.parse(String(init.body)).ops)! : []) {
      const mine = op.basketId === server.id;
      server = applyOp(server, op);
      if (mine && op.type === "finish") server = { ...server, id: String(Number(server.id) + 1) };
    }
    if (loseReply) { loseReply = false; throw new TypeError("reply lost"); }
    return Response.json(server);
  };
});
const keys = (b?: Basket) => b?.items.map((i) => `${i.key}${i.checked ? "+" : ""}`);

test("changes made without reception survive a reload and are sent later", async () => {
  const a = createListStore();
  await a.sync();
  online = false;
  a.change({ type: "add", text: "חלב, לחם" });
  a.change({ type: "check", key: "חלב", checked: true });
  await a.sync();
  assert.deepEqual(keys(a.get().basket), ["חלב+", "לחם"]);
  assert.equal(a.get().trouble, "offline");
  assert.deepEqual(server.items, []);
  const b = createListStore(); // the page was reloaded
  online = true;
  await b.sync();
  assert.deepEqual(keys(server), ["חלב+", "לחם"]);
  assert.deepEqual([b.get().waiting, b.get().trouble], [0, undefined]);
});
test("finishing offline, then adding, puts the new item in the next basket even if the reply is lost", async () => {
  const s = createListStore();
  await s.sync();
  s.change({ type: "add", text: "חלב, לחם" });
  await s.sync();
  online = false;
  s.change({ type: "check", key: "חלב", checked: true });
  s.change({ type: "finish", carry: true });
  s.change({ type: "add", text: "ביצים" });
  await s.sync();
  online = true; loseReply = true;
  await s.sync();
  await s.sync();
  assert.equal(server.id, "2");
  assert.deepEqual(keys(server), ["לחם", "ביצים"]);
  assert.deepEqual(keys(s.get().basket), ["לחם", "ביצים"]);
});
test("server trouble keeps changes, and an ended session asks for a new link", async () => {
  const s = createListStore();
  await s.sync();
  status = 503;
  s.change({ type: "add", text: "חלב" });
  await s.sync();
  assert.deepEqual([s.get().trouble, s.get().waiting], ["server", 1]);
  status = 401;
  await s.sync();
  assert.deepEqual([s.get().phase, s.get().waiting], ["expired", 1]);
});
test("each list keeps its own changes, and one they were taken off leaves the phone", async () => {
  const urls: string[] = [], plain = globalThis.fetch;
  globalThis.fetch = (url, init) => { urls.push(String(url)); return plain(url, init); };
  server.lists = [{ id: "", name: "קניות שלי" }, { id: "7", name: "משרד" }];
  const own = createListStore(), office = createListStore("7");
  await Promise.all([own.sync(), office.sync()]);
  assert.deepEqual(urls, ["/api/basket", "/api/basket?list=7"]);
  online = false;
  office.change({ type: "add", text: "כוסות" });
  await office.sync();
  assert.deepEqual([own.get().waiting, office.get().waiting], [0, 1]);
  online = true; status = 404;
  await office.sync();
  assert.equal(office.get().phase, "gone");
  assert.deepEqual(Object.keys(disk), ["muli-list"]);
  status = 200;
  await office.sync();
  assert.equal(office.get().phase, "ready"); // they were invited again
  delete server.lists;
  await own.sync();
  assert.deepEqual(Object.keys(disk), ["muli-list"]);
});
test("someone else's link clears every list on the phone, and keeps the address", async () => {
  const old = JSON.stringify({ owner: "a", basket: server, pending: [] });
  disk["muli-list"] = old; disk["muli-list-7"] = old;
  server.lists = [{ id: "", name: "קניות שלי" }, { id: "8", name: "חג" }];
  const plain = globalThis.fetch, shown: string[] = [], nothing = () => {};
  globalThis.fetch = async (url, init) => (url === "/api/session" ? Response.json({ owner: "b" }) : plain(url, init));
  Object.assign(globalThis, { addEventListener: nothing, removeEventListener: nothing, document: { visibilityState: "visible", addEventListener: nothing, removeEventListener: nothing },
    location: { hash: `#${"x".repeat(22)}`, pathname: "/l", search: "?list=8" }, history: { replaceState: (_: unknown, __: string, url: string) => shown.push(url) } });
  const s = createListStore("8"), stop = s.start();
  await s.sync();
  stop();
  assert.deepEqual(Object.keys(disk).sort(), ["muli-list", "muli-list-8"]);
  assert.equal(JSON.parse(disk["muli-list"]!).owner, "b");
  assert.deepEqual(shown, ["/l?list=8"]);
});
