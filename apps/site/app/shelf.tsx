"use client";

import { useState } from "react";
import { Bubble } from "./chat.tsx";
import { Art, GOODS } from "./goods.tsx";
import { Start, Tag } from "./parts.tsx";

const ORDER = ["ירקות ופירות", "חלב וביצים", "לחם ומאפים", "מזווה", "חטיפים ומתוקים", "שתייה", "ניקיון ובית"];

/** The whole product in one move: take something off the shelf, and Muli writes the list and the price. */
export function Hero() {
  const [taken, setTaken] = useState(["חלב", "עגבניות"]);
  const goods = taken.map((name) => GOODS.find((g) => g.name === name)!);
  const total = goods.reduce((sum, g) => sum + g.price, 0);
  const toggle = (name: string) => setTaken((t) => t.includes(name) ? t.filter((x) => x !== name) : [...t, name]);
  const answer = [`סידרתי. ${goods.length === 1 ? "פריט אחד" : `${goods.length} פריטים`} ברשימה:`,
    ...ORDER.map((d) => goods.filter((g) => g.department === d)).filter((g) => g.length).map((g) => `\n${g[0]!.icon} *${g[0]!.department}*\n${g.map((x) => x.name).join("\n")}`)].join("\n");
  return (
    <section className="hero">
      <div className="pitch">
        <h1><small>רשימת קניות בוואטסאפ</small> תגידו<br />למלי.</h1>
        <p>כותבים בוואטסאפ מה חסר בבית. מלי מסדר רשימה לפי מחלקות ומחשב כמה יוצא בסופר שלכם, עוד לפני שיצאתם.</p>
        <div className="ways"><Start /><a className="more" href="#aisles">איך משתמשים</a></div>
      </div>
      <div className="talk" aria-live="polite">
        {goods.length > 0 ? <>
          <Bubble me text={taken.join(", ")} />
          <Bubble text={answer} />
          <p className="sum"><Tag price={total} about /><span>{goods.some((g) => g.about) ? "בערך, כי ירקות נשקלים בקופה" : "זה מה שיוצא"}</span></p>
        </> : <><Bubble me text="היי" /><Bubble text={"היי, אני מלי. עגלה עם ראש על הגלגלים 🛒\nמה חסר בבית?"} /></>}
      </div>
      <div className="aisle">
        <p className="hint">נסו: הקישו על מה שחסר לכם</p>
        <ul>{GOODS.map((g) => {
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
      </div>
    </section>
  );
}
