import { type Basket, type Op, applyOp } from "@muli/core";

// The lists on the phone, each with its own place in localStorage. Changes show at once, wait in localStorage, and are sent in order when there is reception.

type WithoutBasket<T> = T extends unknown ? Omit<T, "basketId"> : never;
export type Change = WithoutBasket<Op>;
type Waiting = Op & { id: string };
interface Saved { owner?: string; basket?: Basket; pending: Waiting[] }
export interface Snapshot {
  /** "gone": a shared list they are not on, or not any more. */
  phase: "loading" | "ready" | "expired" | "gone";
  basket?: Basket;
  waiting: number;
  trouble?: "offline" | "server";
}

const HOME = "muli-list"; // the private list. A shared one adds its id
const BATCH = 100;
const POLL_MS = 20_000;
export const LOADING: Snapshot = { phase: "loading", waiting: 0 };

const memory = new Map<string, Saved>(); // what the phone refused to store, as in private mode
// Read from storage every time, so two open tabs don't overwrite each other's changes.
const load = (key: string): Saved => {
  try { return memory.get(key) ?? JSON.parse(localStorage.getItem(key) ?? "null") ?? { pending: [] }; } catch { return { pending: [] }; }
};
const save = (key: string, saved: Saved) => {
  try { localStorage.setItem(key, JSON.stringify(saved)); memory.delete(key); } catch { memory.set(key, saved); }
};
const forget = (key: string) => {
  memory.delete(key);
  try { localStorage.removeItem(key); } catch { /* it was only in memory */ }
};
/** The ids of the shared lists kept on this phone. */
const kept = () => {
  let keys = [...memory.keys()];
  try { keys = [...keys, ...Object.keys(localStorage)]; } catch { /* storage is blocked */ }
  return [...new Set(keys)].filter((k) => k.startsWith(`${HOME}-`)).map((k) => k.slice(HOME.length + 1));
};

const stores = new Map<string, ListStore>();
export type ListStore = ReturnType<typeof createListStore>;
/** One store for each list, so moving between them never sends a change twice. */
export function listStore(list: string): ListStore {
  const store = stores.get(list) ?? createListStore(list);
  stores.set(list, store);
  return store;
}

/** The private list, or the shared one with this id. */
export function createListStore(list = "") {
  const key = list ? `${HOME}-${list}` : HOME, url = list ? `/api/basket?list=${list}` : "/api/basket";
  let snapshot = LOADING;
  let token: string | undefined;
  let expired = false;
  let gone = false;
  let trouble: Snapshot["trouble"];
  let running: Promise<void> | undefined;
  let again = false;
  const listeners = new Set<() => void>();

  const read = () => load(key);
  const write = (saved: Saved) => save(key, saved);
  const refresh = () => {
    const { basket, pending } = read();
    snapshot = {
      phase: expired ? "expired" : gone ? "gone" : basket ? "ready" : "loading",
      basket: basket && pending.reduce(applyOp, basket),
      waiting: pending.length,
      trouble,
    };
    listeners.forEach((l) => l());
  };

  const call = (url: string, body?: object) => fetch(url, {
    signal: AbortSignal.timeout(15_000),
    ...(body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });

  async function tradeLink() {
    const r = await call("/api/session", { token });
    if (!r.ok && r.status !== 401) throw new Error("server");
    if (r.ok) {
      const { owner } = await r.json();
      const home = load(HOME), other = home.owner && home.owner !== owner;
      // Someone else's link on this phone: never mix two people's lists.
      if (other) kept().forEach((id) => forget(`${HOME}-${id}`));
      save(HOME, other ? { owner, pending: [] } : { ...home, owner });
      expired = false;
    }
    // An old link may still belong to someone with an open session, so carry on either way.
    token = undefined;
    history.replaceState(null, "", location.pathname + location.search);
  }

  async function exchange() {
    if (token) await tradeLink();
    for (;;) {
      const { pending } = read();
      // Stop at "finish": whatever comes after it belongs to the next basket, whose id we don't know yet.
      const end = pending.findIndex((o) => o.type === "finish");
      const batch = pending.slice(0, Math.min(BATCH, end < 0 ? BATCH : end + 1));
      const r = batch.length ? await call(url, { ops: batch }) : await call(url);
      if (r.status === 401) { expired = true; return; }
      if (r.status === 404 && list) { gone = true; trouble = undefined; forget(key); return; }
      if (!r.ok && !(r.status === 400 && batch.length)) throw new Error("server");
      const basket: Basket | undefined = r.ok ? await r.json() : undefined; // 400: drop what can never be accepted
      const sent = new Set(batch.map((o) => o.id));
      const finished = batch.at(-1)?.type === "finish";
      const now = read();
      const rest = now.pending.filter((o) => !sent.has(o.id));
      write({
        ...now,
        basket: basket ?? now.basket,
        pending: finished && basket ? rest.map((o) => ({ ...o, basketId: basket.id })) : rest,
      });
      // Lists they left, or were taken off, don't stay on the phone.
      if (basket) kept().filter((id) => id !== list && !basket.lists?.some((l) => l.id === id)).forEach((id) => forget(`${HOME}-${id}`));
      expired = gone = false;
      trouble = undefined;
      refresh();
      if (basket && !rest.length) return;
    }
  }

  function sync(): Promise<void> {
    if (running) { again = true; return running; }
    running = exchange()
      .catch((e) => { trouble = e instanceof Error && e.message === "server" ? "server" : "offline"; again = false; })
      .then(() => {
        running = undefined;
        refresh();
        if (again) { again = false; return sync(); }
      });
    return running;
  }

  /** Changes made without reception on another list are sent too, not only when it is opened again. */
  async function syncAll() {
    await sync();
    if (expired || trouble) return;
    for (const id of ["", ...kept()]) if (id !== list && load(id ? `${HOME}-${id}` : HOME).pending.length) void listStore(id).sync();
  }

  return {
    get: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => void listeners.delete(listener); },
    sync,
    change(change: Change) {
      const saved = read();
      if (!saved.basket) return;
      const op = { ...change, basketId: saved.basket.id, id: `${Date.now()}-${Math.random()}` } as Waiting;
      write({ ...saved, pending: [...saved.pending, op] });
      refresh();
      void sync();
    },
    start() {
      const readLink = () => {
        const found = location.hash.slice(1);
        if (/^[\w-]{22}$/.test(found)) token = found;
      };
      const wake = () => { if (document.visibilityState === "visible") void syncAll(); };
      const newLink = () => { readLink(); wake(); };
      const otherTab = (e: StorageEvent) => { if (e.key === key) refresh(); };
      readLink();
      refresh();
      void syncAll();
      const timer = setInterval(wake, POLL_MS);
      addEventListener("online", wake);
      addEventListener("hashchange", newLink);
      addEventListener("storage", otherTab);
      document.addEventListener("visibilitychange", wake);
      return () => {
        clearInterval(timer);
        removeEventListener("online", wake);
        removeEventListener("hashchange", newLink);
        removeEventListener("storage", otherTab);
        document.removeEventListener("visibilitychange", wake);
      };
    },
  };
}
