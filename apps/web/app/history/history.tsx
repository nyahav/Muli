"use client";

import { formatAmount } from "@muli/core";
import { useEffect, useState } from "react";
import type { HistoryChange, HistoryState } from "../../lib/history.ts";
import { Logo } from "../logo.tsx";
import { openLink } from "../open-link.ts";
import { Back, shekels } from "../parts.tsx";

const monthName = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("he-IL", { month: "long", year: "numeric", timeZone: "UTC" });
const dayName = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("he-IL", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** Taken off the whole receipt and not off one product. */
const offAll = (r: { total: number; items: { paid: number }[] }) => Math.round((r.items.reduce((sum, i) => sum + i.paid, 0) - r.total) * 100) / 100;

export function History() {
  const [state, setState] = useState<HistoryState | "expired" | "error">();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);

  const ask = async (body?: HistoryChange): Promise<HistoryState | "expired" | "error"> => {
    try {
      const r = await fetch("/api/history", { signal: AbortSignal.timeout(15_000), ...(body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
      return r.status === 401 ? "expired" : r.ok ? await r.json() : "error";
    } catch { return "error"; }
  };
  useEffect(() => {
    let on = true;
    (async () => { await openLink().catch(() => {}); const next = await ask(); if (on) setState(next); })();
    return () => { on = false; };
  }, [attempt]);

  if (!state || state === "expired" || state === "error") {
    return (
      <main className="notice" aria-busy={!state}>
        <Logo />
        {!state && <p role="status">רגע, מוציא את הקבלות.</p>}
        {state === "expired" && <><h1>הקישור כבר לא בתוקף</h1><p>כתבו למלי בוואטסאפ ״הקבלות שלי״, ותקבלו קישור חדש.</p></>}
        {state === "error" && <><h1>לא הצלחתי לטעון את הקניות</h1><p>בדקו את החיבור ונסו שוב.</p><button className="primary" onClick={() => { setState(undefined); setAttempt(attempt + 1); }}>לנסות שוב</button></>}
      </main>
    );
  }

  const change = async (body: HistoryChange) => {
    setBusy(true);
    const next = await ask(body);
    setBusy(false);
    setProblem(next === "error");
    if (next !== "error") setState(next);
  };
  const { regulars, suggested, receipts, months, average, trips, needed, reads } = state;
  const shown = regulars.filter((r) => !r.hidden), hidden = regulars.filter((r) => r.hidden);
  return (
    <div className="page plain">
      <header>
        <Logo />
        <h1>הקניות שלי</h1>
        <Back />
      </header>
      <main>
        <p className="problem" role="alert">{problem && "זה לא נשמר. בדקו את החיבור ונסו שוב."}</p>
        <section>
          <h2 className="department">הקבועים</h2>
          {trips < needed && <p>{trips === 0 ? "עוד לא ראיתי קניות" : `ראיתי ${trips === 1 ? "קנייה אחת" : `${trips} קניות`}`}. אחרי {needed} אדע מה אתם קונים בדרך כלל. העתיקו לוואטסאפ של מלי את ה-SMS עם הקישור לקבלה של {reads}. גם קבלות ישנות עוזרות.</p>}
          {trips >= needed && !shown.length && <p>עוד אין מוצר שחוזר בכמה קניות. עוד קבלות יעזרו.</p>}
          {suggested.length > 1 && <button className="primary wide" disabled={busy} onClick={() => change({ type: "add", keys: suggested })}>להוסיף {suggested.length} פריטים לרשימה</button>}
          <ul className={suggested.length > 1 ? "after" : undefined}>{shown.map((r) => (
            <li key={r.key}>
              <div className="row deal-row">
                <span className="name">
                  {r.name} <small>{formatAmount(r)}</small>
                  {r.due && !r.onList && <small className="line"><strong className="choose">כנראה נגמר</strong></small>}
                  {r.about.map((line) => <small key={line} className="line">{line}</small>)}
                </span>
                <span className="usual">
                  <button className="quiet" disabled={busy || r.onList} aria-label={`${r.onList ? "ברשימה" : "להוסיף"}: ${r.name}`} onClick={() => change({ type: "add", keys: [r.key] })}>{r.onList ? "ברשימה" : "להוסיף"}</button>
                  <button className="soft" disabled={busy} aria-label={`${r.name}: לא קבוע`} onClick={() => change({ type: "hide", key: r.key, on: true })}>לא קבוע</button>
                </span>
              </div>
            </li>
          ))}</ul>
          {hidden.length > 0 && <details className="left-out"><summary>סימנתם כלא קבועים: {hidden.length}</summary>{hidden.map((r) => <button key={r.key} className="quiet" disabled={busy} onClick={() => change({ type: "hide", key: r.key, on: false })}>להחזיר את {r.name}</button>)}</details>}
        </section>
        {months.length > 0 && <section>
          <h2 className="department">כמה הוצאתם</h2>
          {average !== undefined && <p className="spent"><span>ממוצע לחודש</span><strong>{shekels(average).replace(".00", "")}</strong></p>}
          <dl className="months">{months.slice(0, 12).map((m) => <div key={m.month}><dt>{monthName(m.month)} <small>{m.count === 1 ? "קבלה אחת" : `${m.count} קבלות`}</small></dt><dd>{shekels(m.total)}</dd></div>)}</dl>
          <p className="note">רק לפי הקבלות ששלחתם. {average !== undefined ? "החודש הנוכחי לא נכנס לממוצע." : "הממוצע יופיע אחרי שני חודשים מלאים עם קבלות."}</p>
        </section>}
        {receipts.length > 0 && <section>
          <h2 className="department">קבלות</h2>
          <ul>{receipts.map((r) => (
            <li key={r.id}>
              <details className="receipt">
                <summary><span className="name">{dayName(r.date)}<small className="line">{r.shop}</small></span><span className="amount">{shekels(r.total)}</span></summary>
                <ul>{r.items.map((i, n) => <li key={n}><span className="name"><bdi>{i.name}</bdi> <small>{i.weighted ? `${i.quantity} ק"ג` : i.quantity > 1 ? `× ${i.quantity}` : ""}</small></span><span className="amount">{shekels(i.paid)}</span></li>)}
                  {offAll(r) > 0 && <li><span className="name">הנחה על כל הקנייה</span><span className="amount"><bdi>-{shekels(offAll(r))}</bdi></span></li>}</ul>
                <button className="remove" disabled={busy} onClick={() => { if (confirm(`למחוק את הקבלה מ-${dayName(r.date)}?`)) change({ type: "delete", id: r.id }); }}>למחוק את הקבלה</button>
              </details>
            </li>
          ))}</ul>
          <p className="note">מלי שומרת רק תאריך, סניף, מוצרים ומחירים. בלי שם, כרטיס או מספר מועדון.</p>
        </section>}
      </main>
    </div>
  );
}
