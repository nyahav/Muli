import { type Basket, type Op, applyOp } from "@muli/core";

// The list on the phone. Changes show at once, wait in localStorage, and are sent in order when there is reception.

type WithoutBasket<T> = T extends unknown ? Omit<T, "basketId"> : never;
export type Change = WithoutBasket<Op>;
type Waiting = Op & { id: string };
interface Saved { owner?: string; basket?: Basket; pending: Waiting[] }
export interface Snapshot {
  phase: "loading" | "ready" | "expired";
  basket?: Basket;
  waiting: number;
  trouble?: "offline" | "server";
}

const KEY = "muli-list";
const BATCH = 100;
const POLL_MS = 20_000;
export const LOADING: Snapshot = { phase: "loading", waiting: 0 };

export function createListStore() {
  let snapshot = LOADING;
  let memory: Saved = { pending: [] };
  let token: string | undefined;
  let expired = false;
  let trouble: Snapshot["trouble"];
  let running: Promise<void> | undefined;
  let again = false;
  const listeners = new Set<() => void>();

  // Read from storage every time, so two open tabs don't overwrite each other's changes.
  const read = (): Saved => {
    try {
      const text = localStorage.getItem(KEY);
      return text ? JSON.parse(text) : memory;
    } catch { return memory; }
  };
  const write = (saved: Saved) => {
    memory = saved;
    try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private mode: keep it in memory */ }
  };
  const refresh = () => {
    const { basket, pending } = read();
    snapshot = {
      phase: expired ? "expired" : basket ? "ready" : "loading",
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
      const saved = read();
      // Someone else's link on this phone: never mix two lists.
      write(saved.owner && saved.owner !== owner ? { owner, pending: [] } : { ...saved, owner });
      expired = false;
    }
    // An old link may still belong to someone with an open session, so carry on either way.
    token = undefined;
    history.replaceState(null, "", location.pathname);
  }

  async function exchange() {
    if (token) await tradeLink();
    for (;;) {
      const { pending } = read();
      // Stop at "finish": whatever comes after it belongs to the next basket, whose id we don't know yet.
      const end = pending.findIndex((o) => o.type === "finish");
      const batch = pending.slice(0, Math.min(BATCH, end < 0 ? BATCH : end + 1));
      const r = batch.length ? await call("/api/basket", { ops: batch }) : await call("/api/basket");
      if (r.status === 401) { expired = true; return; }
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
      expired = false;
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
      const wake = () => { if (document.visibilityState === "visible") void sync(); };
      const newLink = () => { readLink(); wake(); };
      const otherTab = (e: StorageEvent) => { if (e.key === KEY) refresh(); };
      readLink();
      refresh();
      void sync();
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
