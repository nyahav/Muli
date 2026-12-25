"use client";

import { type FormEvent, useEffect, useState } from "react";
import { Allow, CodeField, Frame, REFUSED, Sees, TROUBLE } from "../parts.tsx";

interface Who { name: string; host: string; asksWrite: boolean }
const ask = async (more: object = {}) => {
  const request = Object.fromEntries(new URLSearchParams(location.search));
  const r = await fetch("/api/oauth/authorize", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ request, ...more }), signal: AbortSignal.timeout(15_000) });
  return r.json();
};

/** An agent sent the person here to agree. */
export function Authorize() {
  const [who, setWho] = useState<Who | "bad">();
  const [code, setCode] = useState("");
  const [write, setWrite] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();

  useEffect(() => { ask().then((w) => setWho(w.name ? w : "bad"), () => setWho("bad")); }, []);

  const answer = async (more: object) => {
    if (busy) return;
    setBusy(true);
    setMessage(undefined);
    try {
      const got = await ask(more);
      if (got.to) { location.href = got.to; return; }
      setMessage(REFUSED[got.error] ?? TROUBLE);
    } catch { setMessage(TROUBLE); }
    setBusy(false);
  };

  if (!who) return <Frame title="רגע"><p role="status">בודק מי מבקש להתחבר.</p></Frame>;
  if (who === "bad") return <Frame title="הבקשה לא תקינה"><p>חזרו לסוכן ונסו לחבר אותו שוב. אם זה חוזר, כתבו לי בוואטסאפ ״לחבר סוכן״ וצרו מפתח במקום.</p></Frame>;
  return (
    <Frame title="לתת גישה לרשימות?">
      <div className="chosen"><small>מי מבקש, לפי מה שהוא אומר על עצמו</small><strong><bdi>{who.name}</bdi></strong><small>הגישה תישלח אל <bdi>{who.host}</bdi></small></div>
      <p className="note">אשרו רק אם אתם התחלתם את החיבור עכשיו, בסוכן שלכם. אם מישהו שלח לכם את הדף הזה, סגרו אותו.</p>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); void answer({ answer: write ? "write" : "read", code }); }}>
        <Allow write={write} onChange={setWrite} only={!who.asksWrite} />
        <CodeField value={code} onChange={setCode} />
        <p className="note">אין לכם קוד? כתבו לי בוואטסאפ ״לחבר סוכן״.</p>
        <p className="status" role="status">{message}</p>
        <button className="primary wide" disabled={busy || !code.trim()}>לאשר</button>
        <button type="button" className="secondary wide" disabled={busy} onClick={() => void answer({ answer: "no" })}>לא לאשר</button>
      </form>
      <Sees />
    </Frame>
  );
}
