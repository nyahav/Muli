"use client";

import { type ReactNode, useState } from "react";
import { Icon } from "./chat.tsx";

export interface Step { do: string; why: string; show: ReactNode }

/** One thing Muli does, a step at a time. The button names the step it leads to, and stands with the steps and not in the chat. */
export function Flow({ name, steps }: { name: string; steps: Step[] }) {
  const [at, setAt] = useState(0);
  const next = (at + 1) % steps.length;
  return (
    <div className="flow">
      <ol>{steps.map((s, i) => (
        <li key={s.do} className={i === at ? "now" : undefined}>
          <button aria-current={i === at ? "step" : undefined} onClick={() => setAt(i)}><strong>{s.do}</strong><span>{s.why}</span></button>
        </li>
      ))}</ol>
      <button className="next" onClick={() => setAt(next)}>
        <span><small>{next ? `הצעד הבא, ${next + 1} מתוך ${steps.length}` : "ראיתם הכול"}</small>{next ? steps[next]!.do : "שוב מההתחלה"}</span>
        <Icon d={next ? "M20 12H4M10 6l-6 6 6 6" : "M4 12a8 8 0 1 0 2.5-5.8M4 4v5h5"} />
      </button>
      <div className="stage" role="group" aria-label={`${name}, צעד ${at + 1} מתוך ${steps.length}`}>
        <div className="panels">{steps.map((s, i) => <div key={s.do} className={i === at ? "panel now" : "panel"} aria-hidden={i !== at} inert={i !== at}>{s.show}</div>)}</div>
      </div>
    </div>
  );
}

/** The page people hold in the store. It really ticks. */
export function Shopping() {
  const [done, setDone] = useState(["עגבניות"]);
  const items = [["ירקות ופירות", ["עגבניות", "מלפפונים, 2 ק\"ג"]], ["חלב וביצים", ["חלב × 2", "ביצים"]]] as const;
  return (
    <div className="sheet">
      <p className="count" aria-live="polite">{done.length} מתוך 4 בעגלה</p>
      {items.map(([department, names]) => (
        <div key={department}>
          <p className="department">{department}</p>
          {names.map((n) => (
            <label key={n}><input type="checkbox" checked={done.includes(n)} onChange={() => setDone(done.includes(n) ? done.filter((x) => x !== n) : [...done, n])} /><span>{n}</span></label>
          ))}
        </div>
      ))}
      <p className="small">{done.length === 4 ? "הכול בעגלה." : "נסו לסמן. זה עובד גם כשאין קליטה בסופר."}</p>
    </div>
  );
}
