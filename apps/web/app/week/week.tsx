"use client";

import { DAY_NAMES, type Dish, IDEAS, MAX_SERVINGS, countItems, dishKey, formatAmount, shoppingFor, shortDate, leftOut } from "@muli/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { WeekState } from "../../lib/week.ts";
import { Logo } from "../logo.tsx";
import { openLink } from "../open-link.ts";
import { Back, PriceTag } from "../parts.tsx";

type PlannedDay = WeekState["days"][number];
type Send = (body: object) => Promise<boolean>;

export function Week() {
  const [state, setState] = useState<WeekState | "expired" | "error">();
  const [open, setOpen] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const router = useRouter();

  const load = useCallback(async () => {
    try {
      await openLink();
      const r = await fetch("/api/week", { signal: AbortSignal.timeout(15_000) });
      setState(r.status === 401 ? "expired" : r.ok ? await r.json() : "error");
    } catch { setState("error"); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const send: Send = async (body) => {
    setBusy(true);
    setFailed(false);
    try {
      const r = await fetch("/api/week", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
      if (r.status === 401) { setState("expired"); return false; }
      if (!r.ok) throw new Error();
      setState(await r.json());
      return true;
    } catch { setFailed(true); return false; } finally { setBusy(false); }
  };

  if (!state || state === "expired" || state === "error") {
    return (
      <main className="notice" aria-busy={!state}>
        <Logo />
        {!state && <p role="status">רגע, מתגלגל בין המדפים.</p>}
        {state === "expired" && <><h1>הקישור כבר לא בתוקף</h1><p>כתבו למלי בוואטסאפ ״תוכנית שבועית״, ותקבלו קישור חדש.</p></>}
        {state === "error" && <><h1>לא הצלחתי לטעון את השבוע</h1><p>בדקו את החיבור ונסו שוב.</p><button className="primary" onClick={() => { setState(undefined); void load(); }}>לנסות שוב</button></>}
      </main>
    );
  }

  const { days, own, total } = state;
  const planned = days.filter((d) => d.dish);
  const waiting = planned.filter((d) => !d.listed);
  const dishes = waiting.map((d) => d.dish!);
  const toBuy = shoppingFor(dishes);
  const without = total ? leftOut(total) : [];
  return (
    <div className="page" aria-busy={busy}>
      <header>
        <Logo />
        <h1>השבוע</h1>
        <Back />
      </header>
      <p className="status" role="status">{failed && "לא הצלחתי לשמור. בדקו את החיבור ונסו שוב."}</p>
      <main>
        {!planned.length && (
          <section className="empty">
            <h2>מה אוכלים השבוע?</h2>
            <p>אציע ארוחות, ותחליפו מה שתרצו.</p>
            <button className="primary offer" disabled={busy} onClick={() => void send({ type: "fill" })}>להציע ארבע ארוחות</button>
          </section>
        )}
        {total && total.priced > 0 && (
          <div className="sum">
            <PriceTag price={total.total} deal about={total.about} />
            <p className="note">המחיר הוא לכל האריזות שצריך לקנות{without.length > 0 && `, בלי ${without.join(", ")}`}.</p>
          </div>
        )}
        <section>
          <ul>{days.map((d) => (
            <DayRow key={d.date} day={d} own={own} busy={busy} send={send} open={open === d.date} toggle={() => setOpen(open === d.date ? undefined : d.date)} />
          ))}</ul>
        </section>
        {waiting.some((d) => d.suggested) && <button className="secondary wide" disabled={busy} onClick={() => void send({ type: "again" })}>להציע ארוחות אחרות</button>}
        {waiting.length > 0 && <AtHome dishes={dishes} busy={busy} send={send} />}
      </main>
      {planned.length > 0 && (
        <footer>
          {waiting.length > 0
            ? <button className="primary" disabled={busy} onClick={async () => { if (await send({ type: "list" })) router.push("/l"); }}>{toBuy.length ? `להוסיף ${countItems(toBuy.length)} לרשימה` : "הכול בבית, לסגור את התוכנית"}</button>
            : <Link className="primary link" href="/l">המצרכים ברשימה. לפתוח אותה</Link>}
        </footer>
      )}
    </div>
  );
}

function DayRow({ day, own, busy, open, toggle, send }: { day: PlannedDay; own: string[]; busy: boolean; open: boolean; toggle: () => void; send: Send }) {
  const { date, dish, listed } = day;
  const name = DAY_NAMES[day.weekday]!;
  const mine = new Set(own.map(dishKey));
  const servings = dish?.servings ?? 0;
  return (
    <li>
      <button className="row" aria-expanded={open} onClick={toggle}>
        <span className="day">{name}<small className="line">{shortDate(date)}</small></span>
        <span className="name">
          {dish ? dish.recipe.name : <small>עוד לא מתוכנן</small>}
          {dish && <small className="line">ל-{servings}{listed && ", כבר ברשימה"}</small>}
        </span>
      </button>
      {open && (
        <div className="details">
          {listed && <p className="note above">שינוי כאן יוריד מהרשימה את המצרכים של המנה הזו.</p>}
          <select aria-label={`מה אוכלים ביום ${name}`} disabled={busy} value={dish?.recipe.name ?? ""} onChange={(e) => void send({ type: "set", date, name: e.target.value })}>
            <option value="" disabled>לבחור מנה</option>
            {own.length > 0 && <optgroup label="המתכונים שלי">{own.map((n) => <option key={n}>{n}</option>)}</optgroup>}
            <optgroup label="הצעות של מלי">{IDEAS.filter((i) => !mine.has(dishKey(i.recipe.name))).map((i) => <option key={i.recipe.name}>{i.recipe.name}</option>)}</optgroup>
          </select>
          {dish && (
            <div className="controls after">
              <div className="stepper" role="group" aria-label={`כמה סועדים ביום ${name}`}>
                <button aria-label="עוד" disabled={busy || servings >= MAX_SERVINGS} onClick={() => void send({ type: "servings", date, servings: servings + 1 })}>+</button>
                <output>{servings}</output>
                <button aria-label="פחות" disabled={busy || servings <= 1} onClick={() => void send({ type: "servings", date, servings: servings - 1 })}>−</button>
              </div>
              <strong className="people">{servings === 1 ? "סועד אחד" : "סועדים"}</strong>
            </div>
          )}
          <div className="controls">
            <button className="quiet" disabled={busy} onClick={() => void send({ type: "suggest", date })}>{dish ? "להציע משהו אחר" : "להציע מנה"}</button>
            {dish && <button className="remove" disabled={busy} onClick={() => void send({ type: "clear", date })}>לא מבשלים</button>}
          </div>
        </div>
      )}
    </li>
  );
}

/** One question for the whole week, instead of one per dish. */
function AtHome({ dishes, busy, send }: { dishes: Dish[]; busy: boolean; send: Send }) {
  const all = shoppingFor(dishes.map((d) => ({ ...d, have: [] })));
  const home = (key: string) => dishes.every((d) => !d.recipe.ingredients.some((i) => i.key === key) || d.have.includes(key));
  // Where the line falls when the page opens stays put, so rows don't jump away under a finger.
  const [last] = useState(() => new Set(all.filter((i) => home(i.key)).map((i) => i.key)));
  const sorted = [...all.filter((i) => !last.has(i.key)), ...all.filter((i) => last.has(i.key))];
  return (
    <section>
      <h2 className="department">מה כבר יש בבית?</h2>
      <p className="note above">מה שלא מסומן ייכנס לרשימה, בכמות לכל השבוע.</p>
      <ul>{sorted.map((i) => (
        <li key={i.key}>
          <label className="row">
            <input type="checkbox" checked={home(i.key)} disabled={busy} onChange={(e) => void send({ type: "have", key: i.key, have: e.target.checked })} />
            <span className="name">{i.name}</span>
            <span className="amount">{last.has(i.key) ? "" : formatAmount(i)}</span>
          </label>
        </li>
      ))}</ul>
    </section>
  );
}
