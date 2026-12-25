"use client";

import { useEffect, useState } from "react";
import type { Agent } from "../../lib/agents.ts";
import type { Branch, Shop } from "../../lib/shops.ts";
import { Logo } from "../logo.tsx";
import { openLink } from "../open-link.ts";
import { Back } from "../parts.tsx";
import { type Theme, readTheme, setTheme } from "../theme.ts";

interface State { shop: Shop; chains: { name: string; branches: Branch[] }[]; agents: Agent[] }

export function Settings() {
  const [state, setState] = useState<State | "expired" | "error">();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let gone = false;
    (async () => {
      try {
        await openLink();
        const r = await fetch("/api/settings", { signal: AbortSignal.timeout(15_000) });
        const next = r.status === 401 ? "expired" : r.ok ? await r.json() : "error";
        if (!gone) setState(next);
      } catch { if (!gone) setState("error"); }
    })();
    return () => { gone = true; };
  }, [attempt]);

  if (!state || state === "expired" || state === "error") {
    return (
      <main className="notice" aria-busy={!state}>
        <Logo />
        {!state && <p role="status">רגע, מתגלגל בין המדפים.</p>}
        {state === "expired" && <><h1>הקישור כבר לא בתוקף</h1><p>כתבו למלי בוואטסאפ ״הגדרות״, ותקבלו קישור חדש.</p></>}
        {state === "error" && <><h1>לא הצלחתי לטעון את ההגדרות</h1><p>בדקו את החיבור ונסו שוב.</p><button className="primary" onClick={() => { setState(undefined); setAttempt(attempt + 1); }}>לנסות שוב</button></>}
      </main>
    );
  }
  return (
    <div className="page plain">
      <header>
        <Logo />
        <h1>הגדרות</h1>
        <Back />
      </header>
      <main>
        <Store state={state} chosen={(shop) => setState({ ...state, shop })} />
        <Look />
        <Agents first={state.agents} />
        <section>
          <h2 className="department">הפרטים שלי</h2>
          <p className="note">כדי למחוק את הרשימות וכל מה ששמרתי עליכם, כתבו לי בוואטסאפ ״מחק אותי״. אבקש אישור לפני שאמחק.</p>
        </section>
      </main>
    </div>
  );
}

const plain = (s: string) => s.replace(/["'״׳.,\-]/g, " ").replace(/\s+/g, " ").trim();

function Store({ state: { shop, chains }, chosen }: { state: State; chosen: (shop: Shop) => void }) {
  const mine = chains.find((c) => c.branches.some((b) => b.id === shop.id));
  const [chain, setChain] = useState(mine?.name ?? chains[0]?.name);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<string>();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string>();
  const words = plain(text).split(" ").filter(Boolean);
  const branches = (chains.find((c) => c.name === chain)?.branches ?? []).filter((b) => words.every((w) => plain(`${b.name} ${b.place}`).includes(w)));

  const choose = async (branch: Branch) => {
    if (busy) return;
    setBusy(branch.id);
    setMessage(undefined);
    try {
      const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ branch: branch.id }), signal: AbortSignal.timeout(15_000) });
      if (!r.ok) throw new Error(String(r.status));
      const next = (await r.json()).shop as Shop;
      chosen(next);
      setOpen(false);
      setMessage(`שמרתי. מעכשיו המחירים והמבצעים הם של ${next.name}.`);
    } catch { setMessage("לא הצלחתי לשמור. בדקו את החיבור ונסו שוב."); }
    setBusy(undefined);
  };
  return (
    <section>
      <h2 className="department">הסופר שלי</h2>
      <div className="chosen"><small>המחירים והמבצעים הם של</small><strong>{shop.name}</strong></div>
      <p className="note">אפשר להחליף מתי שרוצים. הרשימה נשארת, ורק המחירים מתעדכנים.</p>
      <p className="status" role="status">{message}</p>
      {!open ? <button className="secondary wide" onClick={() => { setOpen(true); setMessage(undefined); }}>להחליף סופר</button> : <>
      <nav className="chips" aria-label="רשת">
        {chains.map((c) => <button key={c.name} aria-pressed={c.name === chain} onClick={() => { setChain(c.name); setText(""); }}>{c.name}</button>)}
      </nav>
      <div className="add"><input type="search" aria-label={`חיפוש סניף של ${chain}`} placeholder="עיר, רחוב או שם הסניף" value={text} maxLength={40} autoComplete="off" onChange={(e) => setText(e.target.value)} /></div>
      <fieldset className="picks" aria-busy={!!busy}>
        <legend className="note">{branches.length === 1 ? "סניף אחד" : `${branches.length} סניפים`}</legend>
        {branches.map((b) => (
          <label key={b.id} className="pick">
            <input type="radio" name="branch" checked={(busy ?? shop.id) === b.id} onChange={() => void choose(b)} />
            <span className="name"><bdi>{b.name}</bdi>{b.place && <small className="line"><bdi>{b.place}</bdi></small>}</span>
          </label>
        ))}
      </fieldset>
      {!branches.length && <p className="note">לא מצאתי סניף כזה ב{chain}. נסו מילה אחרת, או רשת אחרת.</p>}
      <button className="quiet" onClick={() => setOpen(false)}>להשאיר את {shop.name}</button>
      </>}
      <p className="note">המחירים מגיעים מהקבצים שהרשתות מפרסמות לפי חוק, פעם ביום. סניף שלא מופיע כאן עוד לא מוכר לי.</p>
    </section>
  );
}

/** Personal agents that may use the lists. Connecting starts in WhatsApp, because this page's link lives for a week. */
function Agents({ first }: { first: Agent[] }) {
  const [agents, setAgents] = useState(first);
  const [busy, setBusy] = useState<string>();
  const [message, setMessage] = useState<string>();
  const cut = async ({ id, name }: Agent) => {
    if (busy) return;
    setBusy(id);
    setMessage(undefined);
    try {
      const r = await fetch("/api/agents", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }), signal: AbortSignal.timeout(15_000) });
      if (!r.ok) throw new Error(String(r.status));
      setAgents((await r.json()).agents);
      setMessage(`ניתקתי את ${name}. הוא כבר לא רואה את הרשימות.`);
    } catch { setMessage("לא הצלחתי לנתק. בדקו את החיבור ונסו שוב."); }
    setBusy(undefined);
  };
  return (
    <section>
      <h2 className="department">סוכנים מחוברים</h2>
      <p className="status" role="status">{message}</p>
      {agents.map((a) => (
        <div key={a.id} className="agent">
          <span className="name"><bdi>{a.name}</bdi><small className="line">{a.canWrite ? "קריאה, הוספה וסימון" : "קריאה בלבד"}. שימוש אחרון: {a.used}</small></span>
          <button className="quiet" disabled={!!busy} aria-label={`לנתק את ${a.name}`} onClick={() => void cut(a)}>לנתק</button>
        </div>
      ))}
      <p className="note">{agents.length ? "כדי לחבר עוד סוכן" : "סוכן אישי, כמו Muse או Claude, יכול לקרוא את הרשימות ולהכין מהן קנייה. כדי לחבר אחד"}, כתבו לי בוואטסאפ ״לחבר סוכן״.</p>
    </section>
  );
}

const LOOKS: [Theme, string, string][] = [["phone", "כמו בטלפון", "both"], ["light", "בהיר", "day"], ["dark", "כהה", "night"]];

function Look() {
  const [theme, change] = useState<Theme>(readTheme);
  const [kept, setKept] = useState(true);
  return (
    <section>
      <h2 className="department">מראה</h2>
      <fieldset className="picks looks" aria-label="מראה">
        {LOOKS.map(([value, name, look]) => (
          <label key={value} className="pick">
            <span className={`swatch ${look}`} aria-hidden="true" />
            <span>{name}</span>
            <input type="radio" name="theme" checked={theme === value} onChange={() => { change(value); setKept(setTheme(value)); }} />
          </label>
        ))}
      </fieldset>
      <p className="note">{kept ? "נשמר במכשיר הזה בלבד." : "הדפדפן חוסם שמירה, אז המראה יחזור לקודם כשתסגרו את הדף."}</p>
    </section>
  );
}
