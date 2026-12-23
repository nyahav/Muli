"use client";

import { type Deal, type Product, formatSize, promoText, shortDate } from "@muli/core";
import Link from "next/link";
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { DealsState } from "../../lib/deals.ts";
import { Logo } from "../logo.tsx";
import { openLink } from "../open-link.ts";
import { PriceTag, shekels } from "../parts.tsx";

type Filter = { department?: string; words?: string };
type Added = Record<string, "busy" | "done" | "failed">;

export function Deals() {
  const [state, setState] = useState<DealsState | "expired" | "error">();
  const [filter, setFilter] = useState<Filter>({});
  const [text, setText] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [added, setAdded] = useState<Added>({});
  const chips = useRef<HTMLElement>(null);

  useEffect(() => {
    const stop = new AbortController();
    const query = new URLSearchParams({ ...(filter.department && { department: filter.department }), ...(filter.words && { q: filter.words }) });
    (async () => {
      try {
        await openLink();
        const r = await fetch(`/api/deals?${query}`, { signal: stop.signal });
        const next = r.status === 401 ? "expired" : r.ok ? await r.json() : "error";
        if (!stop.signal.aborted) setState(next);
      } catch { if (!stop.signal.aborted) setState("error"); }
    })();
    return () => stop.abort();
  }, [filter, attempt]);

  useEffect(() => { chips.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: "center", block: "nearest" }); }, [filter]);

  if (!state || state === "expired" || state === "error") {
    return (
      <main className="notice" aria-busy={!state}>
        <Logo />
        {!state && <p role="status">רגע, מתגלגל בין המדפים.</p>}
        {state === "expired" && <><h1>הקישור כבר לא בתוקף</h1><p>כתבו למלי בוואטסאפ ״מבצעי היום״, ותקבלו קישור חדש.</p></>}
        {state === "error" && <><h1>לא הצלחתי לטעון את המבצעים</h1><p>בדקו את החיבור ונסו שוב.</p><button className="primary" onClick={() => { setState(undefined); setAttempt(attempt + 1); }}>לנסות שוב</button></>}
      </main>
    );
  }

  const show = (next: Filter) => { setFilter(next); if (!next.words) setText(""); scrollTo(0, 0); };
  const add = async (p: Product) => {
    setAdded((a) => ({ ...a, [p.id]: "busy" }));
    const ok = await fetch("/api/deals", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productId: p.id }), signal: AbortSignal.timeout(15_000) })
      .then((r) => r.ok, () => false);
    setAdded((a) => ({ ...a, [p.id]: ok ? "done" : "failed" }));
  };
  const { deals, departments, asOf, count } = state;
  const all = !filter.department && !filter.words;
  const sections = all ? departments.map((d) => ({ ...d, deals: deals.filter((x) => x.department === d.name) })) : [{ name: filter.words ? `״${filter.words}״` : filter.department!, count, deals }];
  return (
    <div className="page plain">
      <header>
        <Logo />
        <h1>מבצעי היום</h1>
        <Link className="quiet link" href="/l">לרשימה</Link>
      </header>
      <main>
        <form className="add" role="search" onSubmit={(e: FormEvent) => { e.preventDefault(); show({ words: text.trim() || undefined }); }}>
          <input type="search" aria-label="חיפוש מבצע" placeholder="קפה, שמפו, גבינה" value={text} maxLength={100} enterKeyHint="search" onChange={(e) => setText(e.target.value)} />
          <button className="secondary">לחפש</button>
        </form>
        <nav ref={chips} className="chips" aria-label="מחלקות">
          <button aria-pressed={all} onClick={() => show({})}>הכול</button>
          {departments.map((d) => <button key={d.name} aria-pressed={filter.department === d.name} onClick={() => show({ department: d.name })}>{d.name}</button>)}
        </nav>
        <p className="note">יוחננוף אור יהודה, מחירים מ-<bdi>{asOf}</bdi>. ההנחה היא מול המחיר הרגיל בסניף, והמחיר הקובע הוא בקופה.</p>
        {!deals.length && <section className="empty"><h2>אין היום מבצע כזה</h2><p>אפשר לנסות מילה אחרת.</p></section>}
        {sections.filter((s) => s.deals.length).map((s) => (
          <section key={s.name}>
            <h2 className="department">{s.name}</h2>
            <ul>{s.deals.map((d, i) => <Card key={d.id} deal={d} best={i === 0} added={added} add={add} />)}</ul>
            {all && s.count > s.deals.length && <button className="quiet" onClick={() => show({ department: s.name })}>לכל {s.count} המבצעים ב{s.name}</button>}
            {!all && s.count > s.deals.length && <p className="note">אלה {s.deals.length} ההנחות הגדולות מתוך {s.count}. לשאר אפשר לחפש לפי שם.</p>}
          </section>
        ))}
      </main>
    </div>
  );
}

function Card({ deal, best, added, add }: { deal: Deal; best: boolean; added: Added; add: (p: Product) => void }) {
  const [open, setOpen] = useState(false);
  const { products } = deal;
  const p = products[0]!, promo = p.promo!;
  const many = products.length > 1;
  const per = p.weighted ? ' לק"ג' : promo.qty > 1 ? " ליחידה" : "";
  const terms = promoText(p).replaceAll(" ", "\u00a0");
  const details = [`במקום ${shekels(p.price)}${per}`, `עד ${shortDate(deal.ends)}`].filter(Boolean).join(" · ");
  return (
    <li>
      <div className="row deal-row">
        <PriceTag price={p.weighted && promo.qty !== 1 ? promo.total / promo.qty : promo.total} deal={best} />
        <span className="name">
          {deal.name.replaceAll("/", "/\u200b")}
          <small className="line"><strong>{[terms, `${Math.round(deal.off * 100)}%\u00a0הנחה`, deal.isNew && "חדש"].filter(Boolean).join(" · ")}</strong></small>
          <small className="line">{details}</small>
        </span>
        {many
          ? <button className="quiet" aria-expanded={open} aria-label={`${products.length} סוגים של ${deal.name}`} onClick={() => setOpen(!open)}>{products.length} סוגים</button>
          : <Add product={p} state={added[p.id]} add={add} />}
      </div>
      {many && open && (
        <ul className="details kinds">{products.map((x) => (
          <li key={x.id}><span className="name"><bdi>{x.name}</bdi> <small>{formatSize(x)}</small></span><Add product={x} state={added[x.id]} add={add} /></li>
        ))}</ul>
      )}
    </li>
  );
}

function Add({ product, state, add }: { product: Product; state?: Added[string]; add: (p: Product) => void }) {
  return (
    <button className="quiet" disabled={state === "busy" || state === "done"} aria-label={`${state === "done" ? "נוסף" : "להוסיף"}: ${product.name}`} onClick={() => add(product)}>
      {state === "done" ? "ברשימה" : state === "failed" ? "לנסות שוב" : "להוסיף"}
    </button>
  );
}
