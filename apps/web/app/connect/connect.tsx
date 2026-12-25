"use client";

import { type FormEvent, useEffect, useState } from "react";
import { Allow, CodeField, Copy, Frame, REFUSED, Sees, TROUBLE } from "./parts.tsx";

/** What to give an agent. The link from WhatsApp brings the code after "#", so no server or log sees it. */
export function Connect({ address }: { address: string }) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [write, setWrite] = useState(false);
  const [key, setKey] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();

  useEffect(() => {
    const said = location.hash.slice(1);
    if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(said)) return;
    setCode(said);
    history.replaceState(null, "", location.pathname);
  }, []);

  const make = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage(undefined);
    try {
      const r = await fetch("/api/agents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, name, write }), signal: AbortSignal.timeout(15_000) });
      const got = await r.json();
      if (got.key) setKey(got.key); else setMessage(REFUSED[got.error] ?? TROUBLE);
    } catch { setMessage(TROUBLE); }
    setBusy(false);
  };

  if (key) return (
    <Frame title="המפתח מוכן">
      <p>העתיקו אותו עכשיו, כי הוא מוצג פעם אחת. הדביקו אותו רק בשדה הסודי של הסוכן, ולא בתוך השיחה איתו.</p>
      <Copy text={key} what="המפתח" />
      <p>הכתובת של מלי:</p>
      <Copy text={address} what="הכתובת" />
      <p className="note">אם הסוכן מבקש כותרת, השם הוא Authorization והערך הוא Bearer, רווח, ואז המפתח.</p>
    </Frame>
  );
  return (
    <Frame title="לחבר סוכן אישי">
      <ol className="how">
        <li>בסוכן שלכם, למשל Muse או Claude, בקשו להוסיף חיבור חדש והדביקו את הכתובת הזו:<Copy text={address} what="הכתובת" /></li>
        <li>הסוכן יפתח דף של מלי. בחרו מה מותר לו, והקלידו את הקוד{code && <>: <strong><bdi>{code}</bdi></strong></>}.</li>
        <li>זהו. אפשר לבקש ממנו: ״מה חסר לי ברשימה אצל מלי?״</li>
      </ol>
      <Sees />
      <h2 className="department">הסוכן מבקש מפתח?</h2>
      <p>יש סוכנים שלא פותחים דף, ומבקשים מפתח (API key). אפשר ליצור אותו כאן, עם אותו קוד.</p>
      <form onSubmit={(e) => void make(e)}>
        <CodeField value={code} onChange={setCode} />
        <label className="title" htmlFor="name">שם הסוכן, כדי שתזהו אותו בהגדרות</label>
        <div className="add"><input id="name" value={name} maxLength={30} placeholder="Muse" autoComplete="off" onChange={(e) => setName(e.target.value)} /></div>
        <Allow write={write} onChange={setWrite} />
        <p className="status" role="status">{message}</p>
        <button className="primary wide" disabled={busy || !code.trim()}>ליצור מפתח</button>
      </form>
    </Frame>
  );
}
