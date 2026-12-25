"use client";

import { type ReactNode, useState } from "react";
import { Logo } from "../logo.tsx";

export const REFUSED: Record<string, string> = {
  code: "הקוד לא נכון, או שכבר לא בתוקף. כתבו לי בוואטסאפ ״לחבר סוכן״ ותקבלו קוד חדש.",
  full: "כבר מחוברים חמישה סוכנים. נתקו אחד בהגדרות, ואז נסו שוב.",
};
export const TROUBLE = "משהו השתבש. בדקו את החיבור ונסו שוב.";

export const Frame = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="page plain connect"><header><Logo /><h1>{title}</h1></header><main>{children}</main></div>
);

export function Copy({ text, what }: { text: string; what: string }) {
  const [done, setDone] = useState<boolean>();
  const copy = () => navigator.clipboard.writeText(text).then(() => setDone(true), () => setDone(false));
  return (
    <>
      <div className="copy"><code>{text}</code><button type="button" className="quiet" aria-label={`להעתיק את ${what}`} onClick={() => void copy()}>{done ? "הועתק" : "להעתיק"}</button></div>
      <p className="status" role="status">{done === false && "הדפדפן לא מאפשר להעתיק. סמנו את הטקסט והעתיקו ידנית."}</p>
    </>
  );
}

export const CodeField = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <>
    <label className="title" htmlFor="code">הקוד שקיבלתם בוואטסאפ</label>
    <div className="add"><input id="code" className="code" value={value} maxLength={12} autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} placeholder="ABCD-EFGH" onChange={(e) => onChange(e.target.value)} /></div>
  </>
);

/** Reading is always there. Writing is a choice, and off at first. */
export const Allow = ({ write, onChange, only }: { write: boolean; onChange: (write: boolean) => void; only?: boolean }) => (
  <fieldset className="picks" aria-label="מה הסוכן יוכל לעשות">
    <label className="pick"><input type="radio" name="allow" checked={!write} onChange={() => onChange(false)} /><span className="name">לקרוא בלבד<small className="line">מה חסר, כמויות, מוצרים ומחירים</small></span></label>
    {!only && <label className="pick"><input type="radio" name="allow" checked={write} onChange={() => onChange(true)} /><span className="name">לקרוא, להוסיף ולסמן<small className="line">גם להוסיף מוצרים, לבחור סוג ולסמן שנקנו</small></span></label>}
  </fieldset>
);

export const Sees = () => <p className="note">הסוכן רואה גם רשימות משותפות, אבל לא מספרי טלפון ולא שמות של חברים. המידע מגיע לחברה שמפעילה אותו. הוא לא יכול למחוק רשימות, להזמין אנשים או לשלם דרכי. אפשר לנתק אותו בהגדרות בכל רגע.</p>;
