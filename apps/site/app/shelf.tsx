"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { Bubble, Chat, Icon } from "./chat.tsx";
import { Art, GOODS } from "./goods.tsx";
import { whatsappLink } from "../site.ts";
import { Start, Tag } from "./parts.tsx";

const ORDER = ["ירקות ופירות", "חלב וביצים", "לחם ומאפים", "מזווה", "חטיפים ומתוקים", "שתייה", "ניקיון ובית"];
/** Enough of each name to know it when someone types it. */
const HEARD: [RegExp, string][] = [[/חלב/, "חלב"], [/ביצ/, "ביצים"], [/עגבני/, "עגבניות"], [/לחם/, "לחם"], [/במבה/, "במבה"], [/קוטג/, "קוטג'"], [/מלפפו/, "מלפפונים"], [/אורז/, "אורז"], [/קפה/, "קפה שחור"], [/טואלט/, "נייר טואלט"]];
const count = (n: number) => n === 1 ? "פריט אחד" : `${n} פריטים`;

/** The whole product in one move: take something off the shelf, and Muli writes the list and the price. */
export function Hero() {
  const [taken, setTaken] = useState(["חלב", "עגבניות"]);
  const [answered, setAnswered] = useState(taken); // Muli needs a moment to answer, like in the real chat
  const [lost, setLost] = useState<string>();
  const [draft, setDraft] = useState("");
  const wall = useRef<HTMLDivElement>(null), shelf = useRef<HTMLUListElement>(null);
  const [ends, setEnds] = useState({ start: false, end: false }); // is there more of the shelf on each side
  const typing = answered !== taken;

  useEffect(() => {
    if (!typing) return;
    const timer = setTimeout(() => setAnswered(taken), 750);
    return () => clearTimeout(timer);
  }, [typing, taken]);
  useEffect(() => { wall.current?.scrollTo({ top: wall.current.scrollHeight }); }, [typing, taken, lost]);

  // The page reads from the right, so further along the shelf is a negative scroll.
  const look = () => {
    const el = shelf.current;
    if (!el) return;
    const gone = Math.abs(el.scrollLeft), start = gone > 4, end = gone < el.scrollWidth - el.clientWidth - 4;
    setEnds((e) => e.start === start && e.end === end ? e : { start, end });
  };
  useEffect(() => { look(); addEventListener("resize", look); return () => removeEventListener("resize", look); }, []);
  const move = (way: 1 | -1) => shelf.current?.scrollBy({ left: way * shelf.current.clientWidth * 0.75, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });

  const goods = taken.map((name) => GOODS.find((g) => g.name === name)!);
  const total = goods.reduce((sum, g) => sum + g.price, 0), about = goods.some((g) => g.about);
  const toggle = (name: string) => { setLost(undefined); setTaken((t) => t.includes(name) ? t.filter((x) => x !== name) : [...t, name]); };
  const write = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim(), heard = HEARD.flatMap(([word, name]) => word.test(text) ? name : []);
    if (!text) return;
    setDraft("");
    setLost(heard.length ? undefined : text);
    if (heard.length) setTaken((t) => [...new Set([...t, ...heard])]);
  };
  const answer = [`סידרתי. ${count(goods.length)} ברשימה:`,
    ...ORDER.map((d) => goods.filter((g) => g.department === d)).filter((g) => g.length).map((g) => `\n${g[0]!.icon} *${g[0]!.department}*\n${g.map((x) => x.name).join("\n")}`)].join("\n");

  return (<>
    <section className="hero">
      <div className="pitch">
        <h1><small>רשימת קניות בוואטסאפ</small> תגידו<br />למלי.</h1>
        <Cares />
        <div className="ways">{!whatsappLink && <a className="start" href="#try">נסו את מלי כאן</a>}<Start /></div>
      </div>
      <Chat status={typing ? "מקלידה..." : "מחוברת"} wall={wall} bottom={
        <form className="write-row" onSubmit={write}>
          <div className="box">
            <Icon d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M9 10h.01M15 10h.01M8 14.5c2 3 6 3 8 0" />
            <input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={80} placeholder="הודעה" aria-label="לכתוב למלי, לדוגמה" autoComplete="off" enterKeyHint="send" />
            <Icon d="m20 11-8.5 8.5a5 5 0 0 1-7-7l9-9a3.3 3.3 0 0 1 4.7 4.7l-9 9a1.7 1.7 0 0 1-2.4-2.4l8-8" />
          </div>
          {draft.trim()
            ? <button className="send" aria-label="לשלוח"><Icon d="M20 5 4 12l16 7-3-7zM17 12H9" /></button>
            : <span className="send"><Icon d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3M6 11a6 6 0 0 0 12 0M12 17v4" /></span>}
        </form>
      }>
        {goods.length > 0 && <Bubble me text={taken.join(", ")} />}
        {typing ? <Typing /> : goods.length > 0 ? <>
          <Bubble text={answer} link="לפתוח את הרשימה" />
          <Bubble me text="כמה יוצא?" />
          <Bubble text={`*הסל שלך ביוחננוף אור יהודה גדול: ${about ? "בערך " : ""}${total.toFixed(2)} ₪*\n${count(goods.length)}.${about ? "\nמשקל של ירקות, פירות ובשר הוא הערכה." : ""}\nהמחיר הקובע הוא בקופה.`} />
        </> : <><Bubble me text="היי" /><Bubble text={"*היי, אני מלי!* 🛒\nעגלה עם ראש על הגלגלים.\nמה חסר בבית?"} /></>}
        {lost && !typing && <><Bubble me text={lost} /><Bubble text="כאן באתר אני מכירה רק את מה שעל המדף. בוואטסאפ אפשר לכתוב לי הכול." /></>}
      </Chat>
    </section>
    <section className="aisle" aria-labelledby="try">
      <div className="try">
        <div className="ways"><Start /><a className="more" href="#aisles">איך משתמשים</a></div>
        <h2 id="try">נסו: הקישו על מה שחסר בבית</h2>
        <p className="sum" role="status">{goods.length ? `${count(goods.length)}, ${about ? "בערך " : ""}${total.toFixed(2)} ₪` : "הרשימה ריקה"}</p>
        {(ends.start || ends.end) && <div className="arrows">
          <button aria-label="למוצרים הקודמים" disabled={!ends.start} onClick={() => move(1)}><Icon d="m9 5 7 7-7 7" /></button>
          <button aria-label="לעוד מוצרים" disabled={!ends.end} onClick={() => move(-1)}><Icon d="m15 5-7 7 7 7" /></button>
        </div>}
      </div>
      <ul ref={shelf} onScroll={look}>{GOODS.map((g) => {
        const on = taken.includes(g.name);
        return (
          <li key={g.name}>
            <button aria-pressed={on} onClick={() => toggle(g.name)}>
              <span className="stand"><Art good={g} /></span>
              <span className="edge"><b>{g.name}</b><Tag price={g.price} plain={!on} /></span>
            </button>
          </li>
        );
      })}</ul>
    </section>
  </>);
}

const CARES = ["רשימה שבועית", "מתכונים טעימים", "היסטוריית קניות", "מבצעים שווים", "שתף עם אחרים"];

/** The end of the sentence the title starts. The words change, and stand still for people who asked for less motion. */
function Cares() {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => { if (!document.hidden) setN((i) => (i + 1) % CARES.length); }, 2400);
    return () => clearInterval(timer);
  }, []);
  return (
    <p className="cares">
      <span className="sr">ומלי כבר תדאג לכם ל{CARES.join(", ל")}.</span>
      <span aria-hidden="true">ומלי כבר תדאג לכם <b key={n}>ל{CARES[n]}</b></span>
    </p>
  );
}

const Typing = () => <div className="said typing" role="img" aria-label="מלי מקלידה"><i /><i /><i /></div>;
