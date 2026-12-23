"use client";

import { type BasketItem, DEPARTMENTS, MAX_QUANTITY, type Product, SUPERMARKET, SUPPLIER_IDEAS, type Supplier, type Total, basketTotal, cost, countItems, formatAmount, formatList, formatSize, priceNow, promoText, shownQuantity } from "@muli/core";
import Link from "next/link";
import { type FormEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { type Change, LOADING, createListStore } from "../../lib/list-store.ts";
import { Logo } from "../logo.tsx";
import { PriceTag, shekels } from "../parts.tsx";

const store = createListStore();
const MODE = "muli-shopping";

export function List() {
  const { phase, basket, waiting, trouble } = useSyncExternalStore(store.subscribe, store.get, () => LOADING);
  const [shopping, setShopping] = useState(false);
  const [open, setOpen] = useState<string>();
  const [closed, setClosed] = useState(false);
  const [tab, setTab] = useState<string>();
  const finish = useRef<HTMLDialogElement>(null);
  const shops = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    try { setShopping(localStorage.getItem(MODE) === "1"); } catch { /* storage is blocked */ }
    keepForOffline();
    return store.start();
  }, []);

  const shop = (on: boolean) => {
    setShopping(on);
    setOpen(undefined);
    setClosed(false);
    try { localStorage.setItem(MODE, on ? "1" : "0"); } catch { /* storage is blocked */ }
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
  const suppliers = basket.suppliers ?? [];
  const place = suppliers.length && (tab === SUPERMARKET || suppliers.some((s) => s.name === tab)) ? tab : undefined;
  const at = (name: string) => basket.items.filter((i) => (i.supplier ?? SUPERMARKET) === name);
  const items = place ? at(place) : basket.items;
  const left = items.filter((i) => !i.checked);
  const bought = items.filter((i) => i.checked);
  const elsewhere = place !== undefined && place !== SUPERMARKET;
  const total = basketTotal(basket.items);
  const row = (i: BasketItem) => shopping || i.checked
    ? <Tick key={i.key} item={i} />
    : <Item key={i.key} item={i} suppliers={suppliers} open={open === i.key} toggle={() => setOpen(open === i.key ? undefined : i.key)} />;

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
      </p>

      <main>
        <AddForm onAdd={() => setClosed(false)} />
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
        {!shopping && !place && (
          <nav className="cooks">
            <Link className="cook" href="/week"><strong>השבוע</strong><small>מה אוכלים</small></Link>
            <Link className="cook" href="/recipes"><strong>מתכונים</strong><small>{basket.recipes?.length ? `${basket.recipes.length === 1 ? "מנה אחת" : `${basket.recipes.length} מנות`} בסל` : "מה מבשלים"}</small></Link>
            <Link className="cook" href="/deals"><strong>מבצעים</strong><small>של היום</small></Link>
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
      </main>

      {basket.items.length > 0 && (
        <footer>
          {shopping
            ? <button className="primary" onClick={() => finish.current?.showModal()}>סיימתי</button>
            : <button className="primary" onClick={() => shop(true)}>יוצאים לקנות</button>}
        </footer>
      )}

      <dialog ref={finish} aria-labelledby="finish-title">
        <FinishForm left={basket.items.filter((i) => !i.checked).length} onFinish={(carry) => { store.change({ type: "finish", carry }); shop(false); setClosed(true); }} />
      </dialog>
      <dialog ref={shops} aria-labelledby="shops-title"><Shops suppliers={suppliers} /></dialog>
    </div>
  );
}

/** Off by default. Most households buy everything in one place. */
function Shops({ suppliers }: { suppliers: Supplier[] }) {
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

function AddForm({ onAdd }: { onAdd: () => void }) {
  const [text, setText] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    store.change({ type: "add", text: text.trim() });
    setText("");
    onAdd();
  };
  return (
    <form className="add" onSubmit={submit}>
      <input aria-label="מה חסר?" placeholder="חלב 2, ביצים ועגבניות" value={text} maxLength={2000} enterKeyHint="done"
        autoComplete="off" onChange={(e) => setText(e.target.value)} />
      <button className="secondary">להוסיף</button>
    </form>
  );
}

/** What the price tag leaves out. */
function Summary({ total: t }: { total: Total }) {
  const notes = [
    t.ask.length > 0 && (t.ask.length === 1 ? `צריך לבחור מוצר: ${t.ask[0]}.` : `צריך לבחור מוצר ל-${t.ask.length} פריטים.`),
    t.missing.length > 0 && `בלי מחיר: ${t.missing.join(", ")}.`,
    t.elsewhere.length > 0 && t.priced > 0 && `המחיר הוא לסופר בלבד, בלי ${t.elsewhere.join(", ")}.`,
    t.about && "המשקל של ירקות, פירות ובשר הוא הערכה.",
  ].filter(Boolean);
  return notes.length ? <p className="note">{notes.join(" ")}</p> : null;
}

function Name({ item }: { item: BasketItem }) {
  const { product, match } = item;
  // "קמח, 1.4 ק"ג" means two packages. A plain count already says how many.
  const packs = product && item.unit !== "unit" ? cost(item, product).packs ?? 1 : 1;
  return (
    <span className="name">
      {item.name}{item.optional && <small> (אם יש)</small>}
      {product && <small className="line"><bdi>{product.name}</bdi>{packs > 1 && ` × ${packs}`}</small>}
      {match === "ask" && <small className="line choose">איזה מוצר?</small>}
      {match === "none" && <small className="line">בלי מחיר</small>}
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

function Item({ item, suppliers, open, toggle }: { item: BasketItem; suppliers: Supplier[]; open: boolean; toggle: () => void }) {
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
            <button className="remove" onClick={change({ type: "remove", key: item.key })}>להוריד מהרשימה</button>
          </div>
          {item.recipes && <p className="note">ל{item.recipes.join(" ול")}</p>}
          {suppliers.length > 0 && (
            <label className="where">איפה קונים?
              <select value={item.supplier ?? ""} onChange={(e) => store.change({ type: "place", key: item.key, supplier: e.target.value || null })}>
                <option value="">{SUPERMARKET}</option>
                {suppliers.map((s) => <option key={s.name}>{s.name}</option>)}
              </select>
            </label>
          )}
          {!item.supplier && <Products item={item} />}
        </div>
      )}
    </li>
  );
}

function Products({ item }: { item: BasketItem }) {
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
  if (!products.length) return <p className="note">לא מצאתי מחיר ביוחננוף אור יהודה.</p>;
  return (
    <>
      <fieldset className="prices">
        <legend>{chosen ? "המוצר שלך ביוחננוף אור יהודה" : "איזה מוצר לקחת ביוחננוף אור יהודה?"}</legend>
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
