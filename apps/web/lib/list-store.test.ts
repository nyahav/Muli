import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { type Basket, applyOp, readOps } from "@muli/core";
import { createListStore } from "./list-store.ts";

let disk: Map<string, string>, server: Basket, online: boolean, loseReply: boolean, status: number;
beforeEach(() => {
  disk = new Map(); server = { id: "1", items: [] }; online = true; loseReply = false; status = 200;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v) } });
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
