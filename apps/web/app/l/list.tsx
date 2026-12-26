"use client";

import { type Basket, type BasketItem, DEPARTMENTS, MAX_LISTS, MAX_QUANTITY, PRIVATE, type Product, SUPERMARKET, SUPPLIER_IDEAS, type Supplier, type Total, basketTotal, cost, countItems, formatAmount, formatList, formatSize, isTaken, MAX_MEMBERS, parseItems, priceNow, promoText, shownQuantity } from "@muli/core";
import Link from "next/link";
import { type FormEvent, type RefObject, createContext, use, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { type Change, LOADING, type ListStore, listStore } from "../../lib/list-store.ts";
import { Logo } from "../logo.tsx";
import { Gear, PriceTag, shekels } from "../parts.tsx";

const StoreContext = createContext<ListStore | undefined>(undefined);
const useStore = () => use(StoreContext)!;
const MODE = "muli-shopping";

/** One list at a time. The address says which: "/l" is the private one. */
export function List() {
  const [id, setId] = useState<string>();
  useEffect(() => {
    const read = () => setId(new URLSearchParams(location.search).get("list")?.match(/^\d{1,18}$/)?.[0] ?? "");
    read();
    keepForOffline();
    addEventListener("popstate", read);
    return () => removeEventListener("popstate", read);
  }, []);
  if (id === undefined) return <main className="notice" aria-busy><Logo /><p role="status">רגע, מתגלגל בין המדפים.</p></main>;
  const go = (to: string) => {
    if (to === id) return;
    history.pushState(null, "", to ? `/l?list=${to}` : "/l");
    setId(to);
    scrollTo(0, 0);
  };
  return <StoreContext value={listStore(id)}><OneList key={id} id={id} go={go} /></StoreContext>;
}

function OneList({ id, go }: { id: string; go: (id: string) => void }) {
  const store = useStore();
  const mode = id ? `${MODE}-${id}` : MODE;
  const { phase, basket, waiting, trouble } = useSyncExternalStore(store.subscribe, store.get, () => LOADING);
  const [shopping, setShopping] = useState(false);
  const [open, setOpen] = useState<string>();
  const [closed, setClosed] = useState(false);
  const [tab, setTab] = useState<string>();
  const [text, setText] = useState("");
  const finish = useRef<HTMLDialogElement>(null);
  const shops = useRef<HTMLDialogElement>(null);
  const create = useRef<HTMLDialogElement>(null);
  const manage = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    try { setShopping(localStorage.getItem(mode) === "1"); } catch { /* storage is blocked */ }
    return store.start();
  }, [store, mode]);

  const shop = (on: boolean) => {
    setShopping(on);
    setOpen(undefined);
    setClosed(false);
    try { localStorage.setItem(mode, on ? "1" : "0"); } catch { /* storage is blocked */ }
    scrollTo(0, 0);
  };

  if (phase === "expired") {
    return (
      <main className="notice">
        <Logo />
        <h1>הקישור כבר לא בתוקף</h1>
        <p>כתבו למלי בוואטסאפ ״הרשימה״, ותקבלו קישור חדש.</p>
      </main>
    );
  }
  if (phase === "gone") {
    return (
      <main className="notice">
        <Logo />
        <h1>הרשימה הזו לא פתוחה אצלכם</h1>
        <p>אולי היא נמחקה, או שאתם כבר לא חברים בה.</p>
        <button className="primary" onClick={() => go("")}>לרשימה הפרטית שלי</button>
      </main>
    );
  }
  if (!basket) {
    return (
      <main className="notice" aria-busy={!trouble}>
        <Logo />
        {trouble
          ? <><h1>לא הצלחתי לטעון את הרשימה</h1><p>בדקו את החיבור ונסו שוב.</p><button className="primary" onClick={() => void store.sync()}>לנסות שוב</button></>
          : <p role="status">רגע, מתגלגל בין המדפים.</p>}
      </main>
    );
  }

  // Everything about suppliers stays hidden until someone says they use one.
  const { list } = basket;
  const suppliers = basket.suppliers ?? [];
  const place = suppliers.length && (tab === SUPERMARKET || suppliers.some((s) => s.name === tab)) ? tab : undefined;
  const at = (name: string) => basket.items.filter((i) => (i.supplier ?? SUPERMARKET) === name);
  const items = place ? at(place) : basket.items;
  const left = items.filter((i) => !i.checked);
  const bought = items.filter((i) => i.checked);
  const elsewhere = place !== undefined && place !== SUPERMARKET;
  const total = basketTotal(basket.items);
  // One thing in the box is a search. Several at once are simply added.
  const typed = parseItems(text);
  const wanted = typed.length === 1 && typed[0]!.name.length > 1 ? typed[0]!.name : undefined;
  const row = (i: BasketItem) => shopping || i.checked
    ? <Tick key={i.key} item={i} />
    : <Item key={i.key} item={i} shop={basket.shop ?? "סופר"} suppliers={suppliers} list={list} taken={isTaken(basket, i)} open={open === i.key} toggle={() => setOpen(open === i.key ? undefined : i.key)} />;

  return (
    <div className={shopping ? "page shopping" : "page"}>
      <header>
        <Logo />
        <h1 aria-live="polite">{shopping ? `${bought.length} מתוך ${items.length} בעגלה` : countItems(left.length)}</h1>
        {!shopping && !elsewhere && total.priced > 0 && <PriceTag price={total.total} deal about={total.about} />}
        {shopping && <button className="quiet" onClick={() => shop(false)}>לעריכה</button>}
      </header>

      <p className="status" role="status">
        {trouble === "offline" && `אין קליטה כרגע. ${waiting ? "השינויים שמורים בטלפון ויישלחו כשהיא תחזור." : "הרשימה שמורה בטלפון."}`}
        {trouble === "server" && "לא הצלחתי לעדכן. השינויים שמורים בטלפון, ואנסה שוב מיד."}
        {!trouble && basket.taken && `כבר נתפס: ${basket.taken.join(", ")}. אפשר לבחור משהו אחר.`}
      </p>

      <main>
        {!shopping && <Link className="shop" href="/settings"><span>{basket.shop ? <>המחירים של <bdi>{basket.shop}</bdi></> : "הסופר שלי"}</span><Gear />הגדרות</Link>}
        {!shopping && basket.lists && <Switcher lists={basket.lists} id={id} go={go} create={() => create.current?.showModal()} />}
        <AddForm text={text} setText={setText} onAdd={() => setClosed(false)} />
        {wanted ? <Found key="found" words={wanted} basket={basket} close={() => setText("")} /> : <>
        {suppliers.length > 0 && (
          <nav className="chips" aria-label="איפה קונים">
            <button aria-pressed={!place} onClick={() => setTab(undefined)}>הכול</button>
            {[SUPERMARKET, ...suppliers.map((s) => s.name)].map((name) => (
              <button key={name} aria-pressed={place === name} onClick={() => setTab(name)}>{name} <small>{at(name).filter((i) => !i.checked).length}</small></button>
            ))}
          </nav>
        )}
        {!shopping && !elsewhere && <Summary total={total} />}
        {!shopping && elsewhere && left.length > 0 && <Share name={place} items={left} />}
        {!shopping && !place && !list && (
          <nav className="cooks">
            <Link className="cook" href="/week"><strong>השבוע</strong><small>מה אוכלים</small></Link>
            <Link className="cook" href="/recipes"><strong>מתכונים</strong><small>{basket.recipes?.length ? `${basket.recipes.length === 1 ? "מנה אחת" : `${basket.recipes.length} מנות`} בסל` : "מה מבשלים"}</small></Link>
            <Link className="cook" href="/deals"><strong>מבצעים</strong><small>של היום</small></Link>
            <Link className="cook" href="/history"><strong>קבועים</strong><small>מה קונים בדרך כלל</small></Link>
          </nav>
        )}
        {elsewhere && !items.length && <section className="empty"><h2>אין כרגע כלום ל{place}</h2></section>}
        {!elsewhere && !basket.items.length && (
          <section className="empty">
            <h2>{closed ? "הסל סגור." : "הרשימה ריקה"}</h2>
            <p>{closed ? "הגלגל שלי כמעט ישר היום." : "מה חסר בבית? אפשר לכתוב כמה דברים יחד."}</p>
          </section>
        )}
        {!left.length && bought.length > 0 && <section className="empty"><h2>הכול בעגלה</h2></section>}
        {DEPARTMENTS.map((d) => [d, left.filter((i) => i.department === d && (elsewhere || !i.supplier))] as const)
          .filter(([, items]) => items.length)
          .map(([d, items]) => <section key={d}><h2 className="department">{d}</h2><ul>{items.map(row)}</ul></section>)}
        {!place && suppliers.map((s) => [s.name, left.filter((i) => i.supplier === s.name)] as const)
          .filter(([, there]) => there.length)
          .map(([name, there]) => <section key={name}><h2 className="department">{name}</h2><ul>{there.map(row)}</ul></section>)}
        {bought.length > 0 && <section><h2 className="department">כבר בעגלה</h2><ul>{bought.map(row)}</ul></section>}
        {!shopping && !place && <button className="quiet after" onClick={() => shops.current?.showModal()}>{suppliers.length ? "איפה קונים?" : "קונים גם אצל ירקן או קצב?"}</button>}
        {!shopping && !place && !basket.lists && <button className="quiet" onClick={() => create.current?.showModal()}>רשימה עם עוד אנשים?</button>}
        {!shopping && !place && list && <button className="quiet" onClick={() => manage.current?.showModal()}>{list.members.length === 1 ? "ניהול הרשימה והזמנת אנשים" : `מי ברשימה? ${list.members.length} אנשים`}</button>}
        </>}
      </main>

      {basket.items.length > 0 && (
        <footer>
          {shopping && list && !list.mine
            ? <button className="primary" onClick={() => shop(false)}>לחזור לרשימה</button> /* only the manager closes it for everyone */
            : shopping
            ? <button className="primary" onClick={() => finish.current?.showModal()}>סיימתי</button>
            : <button className="primary" onClick={() => shop(true)}>יוצאים לקנות</button>}
        </footer>
      )}

      <dialog ref={finish} aria-labelledby="finish-title">
        <FinishForm left={basket.items.filter((i) => !i.checked).length} onFinish={(carry) => { store.change({ type: "finish", carry }); shop(false); setClosed(true); }} />
      </dialog>
      <dialog ref={shops} aria-labelledby="shops-title"><Shops suppliers={suppliers} /></dialog>
      <dialog ref={create} aria-labelledby="create-title"><NewList dialog={create} go={go} /></dialog>
      {list && <dialog ref={manage} aria-labelledby="manage-title"><Manage list={list} dialog={manage} go={go} /></dialog>}
    </div>
  );
}

function Switcher({ lists, id, go, create }: { lists: { id: string; name: string }[]; id: string; go: (id: string) => void; create: () => void }) {
  const here = useRef<HTMLButtonElement>(null);
  useEffect(() => { here.current?.scrollIntoView({ block: "nearest", inline: "center" }); }, []); // in new browsers it returns a promise, which is no cleanup
  return (
    <nav className="chips lists" aria-label="הרשימות שלי">
      {lists.map((l) => <button key={l.id} ref={l.id === id ? here : undefined} aria-pressed={l.id === id} onClick={() => go(l.id)}><bdi>{l.name}</bdi></button>)}
      {lists.length < MAX_LISTS && <button onClick={create}>רשימה חדשה +</button>}
    </nav>
  );
}

const PROBLEMS: Record<string, string> = {
  taken: "כבר יש לכם רשימה בשם הזה.", full: `יש לכם כבר ${MAX_LISTS} רשימות, וזה המקסימום.`,
  gone: "הרשימה השתנתה בינתיים. סגרו ונסו שוב.", "not yours": "את זה יכול רק מי שמנהל את הרשימה.",
};
/** Changes to the lists themselves need reception: other people are waiting on the other side. */
async function changeLists(body: object): Promise<{ id?: string; error?: string }> {
  try {
    const r = await fetch("/api/lists", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
    const answer = await r.json();
    return r.ok ? answer : { error: PROBLEMS[answer.error] ?? "לא הצלחתי. נסו שוב בעוד רגע." };
  } catch { return { error: "לא הצלחתי. צריך קליטה בשביל זה." }; }
}

/** An empty value is no limit. */
function Limit({ value, change }: { value: number | null; change: (limit: number | null) => void }) {
  return (
    <label className="where">כמה אנשים יכולים להירשם לאותו מוצר?
      <select value={value ?? ""} onChange={(e) => change(e.target.value ? Number(e.target.value) : null)}>
        <option value="1">אדם אחד</option>
        {Array.from({ length: MAX_MEMBERS - 1 }, (_, i) => <option key={i} value={i + 2}>עד {i + 2} אנשים</option>)}
        <option value="">בלי הגבלה</option>
      </select>
    </label>
  );
}

function NewList({ dialog, go }: { dialog: RefObject<HTMLDialogElement | null>; go: (id: string) => void }) {
  const [name, setName] = useState("");
  const [limit, setLimit] = useState<number | null>(1);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    const { id, error } = await changeLists({ type: "create", name, limit });
    setBusy(false);
    setError(error);
    if (id) { dialog.current?.close(); go(id); }
  };
  return (
    <form onSubmit={submit}>
      <h2 id="create-title">רשימה חדשה</h2>
      <p>ליום הולדת, לחג, למשרד או לבית. רק מי שתזמינו יראה אותה. ״{PRIVATE}״ נשארת פרטית.</p>
      <input className="field" aria-label="שם הרשימה" placeholder="למשל יום הולדת בגן" value={name} maxLength={24} autoComplete="off" onChange={(e) => setName(e.target.value)} />
      <Limit value={limit} change={setLimit} />
      <p className="problem" role="status">{error}</p>
      <button className="primary" disabled={busy}>לפתוח רשימה</button>
      <button type="button" className="quiet" onClick={() => dialog.current?.close()}>ביטול</button>
    </form>
  );
}

/** Who is on a shared list. Its manager also renames, removes and deletes; the others can leave. */
function Manage({ list, dialog, go }: { list: NonNullable<Basket["list"]>; dialog: RefObject<HTMLDialogElement | null>; go: (id: string) => void }) {
  const store = useStore();
  const [name, setName] = useState(list.name);
  const [sure, setSure] = useState<{ type: "leave" | "delete" | "remove"; user?: string; name?: string }>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const alone = list.members.length === 1;
  const send = async (body: { type: string; user?: string; name?: string; limit?: number | null }) => {
    if (busy) return;
    setBusy(true);
    const { error } = await changeLists({ type: body.type, user: body.user, name: body.name, limit: body.limit, list: list.id });
    setBusy(false);
    setError(error);
    setSure(undefined);
    if (error) return;
    void store.sync();
    if (body.type === "leave" || body.type === "delete") go("");
    else if (body.type === "rename") dialog.current?.close();
  };
  if (sure) {
    const [title, text, yes] = {
      leave: [`לעזוב את ״${list.name}״?`, "היא תישאר לשאר החברים. כדי לחזור תצטרכו הזמנה חדשה.", "לעזוב"],
      delete: [`למחוק את ״${list.name}״?`, `הרשימה וכל מה שבה יימחקו${alone ? "" : " לכל החברים"}, ואי אפשר לשחזר.`, "למחוק"],
      remove: [`להסיר את ${sure.name}?`, "הרשימה תיסגר שם מיד. מה שכבר נוסף יישאר בה.", "להסיר"],
    }[sure.type];
    return (
      <form onSubmit={(e) => { e.preventDefault(); void send(sure); }}>
        <h2 id="manage-title">{title}</h2>
        <p>{text}</p>
        <button className="remove" disabled={busy}>{yes}</button>
        <button type="button" className="quiet" onClick={() => setSure(undefined)}>לא עכשיו</button>
      </form>
    );
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); void send({ type: "rename", name }); }}>
      <h2 id="manage-title">{list.name}</h2>
      <ul className="members">{list.members.map((m, i) => (
        <li key={m.id}>
          <span className="name"><bdi>{m.name}</bdi>{(m.me || i === 0) && <small> ({[m.me && "אתם", i === 0 && "ניהול"].filter(Boolean).join(", ")})</small>}</span>
          {list.mine && !m.me && <button type="button" className="quiet" aria-label={`להסיר: ${m.name}`} onClick={() => setSure({ type: "remove", user: m.id, name: m.name })}>להסיר</button>}
        </li>
      ))}</ul>
      <p className="note">להזמנת אנשים כתבו למלי בוואטסאפ: ״להזמין ל{list.name}״.</p>
      {list.mine && (
        <div className="rename">
          <input className="field" aria-label="שם הרשימה" value={name} maxLength={24} autoComplete="off" onChange={(e) => setName(e.target.value)} />
          <button className="secondary" disabled={busy || !name.trim() || name.trim() === list.name}>לשנות שם</button>
        </div>
      )}
      {list.mine && <Limit value={list.limit} change={(limit) => void send({ type: "limit", limit })} />}
      <p className="problem" role="status">{error}</p>
      <button type="button" className="primary" onClick={() => dialog.current?.close()}>סגירה</button>
      <div className="ends">
        {!alone && <button type="button" className="quiet" onClick={() => setSure({ type: "leave" })}>לעזוב את הרשימה</button>}
        {list.mine && <button type="button" className="quiet danger" onClick={() => setSure({ type: "delete" })}>למחוק את הרשימה</button>}
      </div>
    </form>
  );
}

/** Off by default. Most households buy everything in one place. */
function Shops({ suppliers }: { suppliers: Supplier[] }) {
  const store = useStore();
  const rows = [...suppliers, ...SUPPLIER_IDEAS.filter((s) => !suppliers.some((x) => x.name === s.name))].sort((a, b) => a.name.localeCompare(b.name, "he"));
  return (
    <form method="dialog">
      <h2 id="shops-title">איפה קונים?</h2>
      <p>סמנו רק מקומות שאתם קונים בהם בנוסף לסופר. הרשימה תתחלק לפיהם.</p>
      <ul>{rows.map((s) => (
        <li key={s.name}>
          <label className="row flat">
            <input type="checkbox" checked={suppliers.some((x) => x.name === s.name)} onChange={(e) => store.change({ type: "supplier", supplier: s, on: e.target.checked })} />
            <span className="name">{s.name}<small className="line">{s.departments.join(", ")}</small></span>
          </label>
        </li>
      ))}</ul>
      <p className="note">מקום אחר? כתבו למלי בוואטסאפ, למשל ״קונים ירקות בשוק״.</p>
      <button className="primary">סיימתי</button>
    </form>
  );
}

/** The person sends it on themselves. Muli never messages a shop. */
function Share({ name, items }: { name: string; items: BasketItem[] }) {
  const [done, setDone] = useState<"copied" | "failed">();
  const send = async () => {
    const text = formatList(items).replaceAll("*", "");
    setDone(undefined);
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); setDone("copied"); }
    } catch (e) { if (!(e instanceof Error && e.name === "AbortError")) setDone("failed"); }
  };
  return (
    <div className="share">
      <button className="secondary wide" onClick={() => void send()}>לשלוח את הרשימה ל{name}</button>
      <p className="status" role="status">{done === "copied" && "הרשימה הועתקה. אפשר להדביק אותה בהודעה."}{done === "failed" && "לא הצלחתי להעתיק. אפשר לכתוב למלי ״רשימה ל" + name + "״."}</p>
    </div>
  );
}

function FinishForm({ left, onFinish }: { left: number; onFinish: (carry: boolean) => void }) {
  return (
    <form method="dialog">
      <h2 id="finish-title">{left ? `${left === 1 ? "נשאר" : "נשארו"} ${countItems(left)}` : "לסגור את הסל?"}</h2>
      {left > 0 && <p>לשמור לסל הבא?</p>}
      <button className="primary" onClick={() => onFinish(true)}>{left ? "כן, לשמור לסל הבא" : "כן, סיימתי"}</button>
      {left > 0 && <button className="secondary" onClick={() => onFinish(false)}>לא, לסגור בלי לשמור</button>}
      <button className="quiet">עוד לא סיימתי</button>
    </form>
  );
}

function AddForm({ text, setText, onAdd }: { text: string; setText: (text: string) => void; onAdd: () => void }) {
  const store = useStore();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    store.change({ type: "add", text: text.trim() });
    setText("");
    onAdd();
  };
  return (
    <form className="add" onSubmit={submit}>
      <input aria-label="מה חסר? חיפוש מוצר או הוספה לרשימה" placeholder="מה חסר? למשל חלב" value={text} maxLength={2000} enterKeyHint="done"
        autoComplete="off" onChange={(e) => setText(e.target.value)} />
      <button className="secondary">להוסיף</button>
    </form>
  );
}

/** What the store has, while typing. The plain word can still be added with the button above. */
function Found({ words, basket, close }: { words: string; basket: Basket; close: () => void }) {
  const store = useStore();
  const [found, setFound] = useState<{ words: string; products: Product[]; count: number; asOf: string | null } | "error">();
  useEffect(() => {
    const stop = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/prices?all=1&q=${encodeURIComponent(words)}`, { signal: stop.signal })
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then((r) => setFound({ ...r, words }), () => { if (!stop.signal.aborted) setFound("error"); });
    }, 250);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [words]);

  const here = found && found !== "error" ? found : undefined;
  return (
    <section>
      <div className="found">
        <h2>{here ? `${here.count === 1 ? "מוצר אחד" : `${here.count} מוצרים`} ל״${here.words}״` : "מחפשת…"}</h2>
        <button className="quiet" onClick={close}>לסגור</button>
      </div>
      <p className="status" role="status">{found === "error" && "אין מחירים כרגע. אפשר להוסיף את מה שכתבתם, גם בלי לבחור מוצר."}</p>
      {here && !here.products.length && <p className="note">אין מוצר כזה ב{basket.shop ?? "סופר"}. אפשר בכל זאת להוסיף אותו לרשימה עם הכפתור למעלה.</p>}
      <ul>{here?.products.map((p) => {
        const on = basket.items.some((i) => i.product?.id === p.id && !i.checked);
        const details = [formatSize(p), p.weighted && 'לק"ג', p.promo?.qty === 1 && `במבצע, במקום ${shekels(p.price)}`, p.promo && promoText(p)].filter(Boolean).join(" · ");
        return (
          <li key={p.id} className="row still">
            <PriceTag price={priceNow(p)} deal={p.promo?.qty === 1} />
            <span className="name"><bdi>{p.name}</bdi><small className="line">{details}</small></span>
            <button className="quiet" disabled={on} aria-label={`${on ? "ברשימה" : "להוסיף"}: ${p.name}`} onClick={() => store.change({ type: "product", product: p })}>{on ? "ברשימה" : "להוסיף"}</button>
          </li>
        );
      })}</ul>
      {here && here.count > here.products.length && <p className="note">אלה {here.products.length} הראשונים. מילה נוספת תצמצם את החיפוש.</p>}
      {here && here.products.length > 0 && <p className="note">מחירים מ-<bdi>{here.asOf}</bdi>. המחיר הקובע הוא בקופה.</p>}
    </section>
  );
}

/** What the price tag leaves out, in one line. Nothing when the price covers everything. */
function Summary({ total: t }: { total: Total }) {
  const out = t.ask.length + t.missing.length;
  const shop = t.elsewhere.length > 0 && t.priced > 0 && `המחיר הוא לסופר בלבד, בלי ${t.elsewhere.join(", ")}.`;
  if (!out) return shop ? <p className="note">{shop}</p> : null;
  return (
    <details className="note left-out">
      <summary>{out === 1 ? "פריט אחד לא נכלל במחיר" : `${out} פריטים לא נכללים במחיר`}</summary>
      {t.ask.length > 0 && <p><strong>צריך לבחור מוצר:</strong> {t.ask.join(", ")}</p>}
      {t.missing.length > 0 && <p><strong>בלי מחיר בסניף:</strong> {t.missing.join(", ")}</p>}
      {shop && <p>{shop}</p>}
    </details>
  );
}

function Name({ item }: { item: BasketItem }) {
  const { product, match } = item;
  // "קמח, 1.4 ק"ג" means two packages. A plain count already says how many.
  const packs = product && item.unit !== "unit" ? cost(item, product).packs ?? 1 : 1;
  return (
    <span className="name">
      {item.name}{item.optional && <small> (אם יש)</small>}
      {!!item.takers?.length && <span className="takers"> - {item.takers.map((t, i) => <span key={t.id}>{i > 0 && ", "}<bdi>{t.name}</bdi></span>)}</span>}
      {product && <small className="line"><bdi>{product.name}</bdi>{packs > 1 && ` × ${packs}`}</small>}
      {match === "ask" && <small className="line choose">איזה מוצר?</small>}
      {match === "none" && <small className="line">בלי מחיר</small>}
      {item.by && !item.takers?.length && <small className="line">לבקשת <bdi>{item.by}</bdi></small>}
    </span>
  );
}

function Amount({ item }: { item: BasketItem }) {
  const price = item.product && cost(item, item.product);
  return (
    <span className="amount">
      {formatAmount(item)}
      {price && <small className="line">{price.about && "כ-"}<bdi>{shekels(price.total)}</bdi></small>}
    </span>
  );
}

function Tick({ item }: { item: BasketItem }) {
  const store = useStore();
  return (
    <li>
      <label className="row">
        <input type="checkbox" checked={item.checked} onChange={(e) => store.change({ type: "check", key: item.key, checked: e.target.checked })} />
        <Name item={item} />
        <Amount item={item} />
      </label>
    </li>
  );
}

const STEP: Partial<Record<BasketItem["unit"], number>> = { kg: 0.5, l: 0.5, g: 100, ml: 100 };

function Item({ item, shop, suppliers, list, taken, open, toggle }: { item: BasketItem; shop: string; suppliers: Supplier[]; list: Basket["list"]; taken: boolean; open: boolean; toggle: () => void }) {
  const store = useStore();
  const step = STEP[item.unit] ?? 1;
  const change = (c: Change) => () => store.change(c);
  const now = shownQuantity(item);
  const setTo = (quantity: number) => change({ type: "quantity", key: item.key, quantity: Math.round(quantity * 100) / 100 });
  return (
    <li>
      <button className="row" aria-expanded={open} onClick={toggle}>
        <Name item={item} />
        <Amount item={item} />
      </button>
      {open && (
        <div className="details">
          <div className="controls">
            <div className="stepper" role="group" aria-label={`כמות: ${item.name}`}>
              <button aria-label="עוד" disabled={now + step > MAX_QUANTITY} onClick={setTo(now + step)}>+</button>
              <output>{now}</output>
              <button aria-label="פחות" disabled={now - step <= 0} onClick={setTo(now - step)}>−</button>
            </div>
            <button className="remove" onClick={change({ type: "remove", key: item.key })}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5.5h14M8 5.5v-2h4v2M5 5.5l.8 11.5h8.4L15 5.5M8.5 9v5M11.5 9v5" /></svg>
              להוריד מהרשימה</button>
          </div>
          {list && list.members.length > 1 && (taken
            ? <p className="note">כבר יש מי שמביא את זה.</p>
            : <button className="secondary wide" onClick={change({ type: "claim", key: item.key, on: !item.takers?.some((t) => t.me) })}>{item.takers?.some((t) => t.me) ? "להוריד אותי מזה" : "אני על זה"}</button>)}
          {item.recipes && <p className="note">ל{item.recipes.join(" ול")}</p>}
          {suppliers.length > 0 && (
            <label className="where">איפה קונים?
              <select value={item.supplier ?? ""} onChange={(e) => store.change({ type: "place", key: item.key, supplier: e.target.value || null })}>
                <option value="">{SUPERMARKET}</option>
                {suppliers.map((s) => <option key={s.name}>{s.name}</option>)}
              </select>
            </label>
          )}
          {!item.supplier && <Products item={item} shop={shop} />}
        </div>
      )}
    </li>
  );
}

function Products({ item, shop }: { item: BasketItem; shop: string }) {
  const store = useStore();
  const [found, setFound] = useState<{ products: Product[]; asOf: string | null } | "error">();
  const query = item.name;
  useEffect(() => {
    const stop = new AbortController();
    fetch(`/api/prices?q=${encodeURIComponent(query)}`, { signal: stop.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setFound, () => { if (!stop.signal.aborted) setFound("error"); });
    return () => stop.abort();
  }, [query]);

  if (!found) return <p className="note" role="status">בודק מחירים…</p>;
  if (found === "error") return <p className="note">אין מחירים כרגע. צריך קליטה כדי לבדוק.</p>;
  const chosen = item.product;
  // The chosen product always shows, even when it isn't among the usual results.
  const products = chosen && !found.products.some((p) => p.id === chosen.id) ? [chosen, ...found.products] : found.products;
  if (!products.length) return <p className="note">לא מצאתי מחיר ב{shop}.</p>;
  return (
    <>
      <fieldset className="prices">
        <legend>{chosen ? `המוצר שלך ב${shop}` : `איזה מוצר לקחת ב${shop}?`}</legend>
        {products.map((p) => (
          <label key={p.id}>
            <input type="radio" name={`product-${item.key}`} checked={chosen?.id === p.id}
              onChange={() => store.change({ type: "choose", key: item.key, product: p })} />
            <PriceTag price={priceNow(p)} deal={p.promo?.qty === 1} />
            <span>
              <bdi>{p.name}</bdi>
              <small>{[formatSize(p), p.promo?.qty === 1 && `במבצע, במקום ${shekels(p.price)}`, p.promo && p.promo.qty !== 1 && `מבצע: ${promoText(p)}`, p.promo?.qty === 1 && promoText(p)].filter(Boolean).join(" · ")}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="note">מחירים מ-<bdi>{found.asOf}</bdi>. המחיר הקובע הוא בקופה.</p>
    </>
  );
}

/** Saves the page itself on the phone, so it also opens in a store without reception. */
function keepForOffline() {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready).then((worker) => {
    const files = performance.getEntriesByType("resource").map((r) => new URL(r.name))
      .filter((u) => u.origin === location.origin && u.pathname.startsWith("/_next/static/"));
    worker.active?.postMessage(["/l", ...files.map((u) => u.pathname + u.search)]);
  }).catch(() => { /* the list still works online */ });
}
