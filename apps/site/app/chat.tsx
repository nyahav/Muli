import { Fragment, type ReactNode, type Ref } from "react";
import { Logo } from "../../web/app/logo.tsx";

/** WhatsApp's *bold*, one line under the other, and a price that never loses its ₪ to the next line. */
export function Said({ text }: { text: string }) {
  return <>{text.replaceAll(" ₪", "\u00a0₪").split("\n").map((line, i) => <Fragment key={i}>{i > 0 && <br />}{line.split("*").map((part, j) => j % 2 ? <b key={j}>{part}</b> : part)}</Fragment>)}</>;
}
export interface Message { me?: boolean; who?: string; text: string; buttons?: string[]; link?: string }
export function Bubble({ me, who, text, buttons, link }: Message) {
  return (
    <div className={me ? "said me" : "said"}>
      {who && <small>{who}</small>}
      <p><Said text={text} /><span className="time" aria-hidden="true">12:01{me && <svg viewBox="0 0 18 11"><path d="m1 6 3.5 3.5L12 1.5M7.5 8 9 9.5 17 1.5" /></svg>}</span></p>
      {link && <span className="tap"><Icon d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />{link}</span>}
      {buttons?.map((b) => <span key={b} className="tap"><Icon d="M20 19v-3a5 5 0 0 0-5-5H4M9 6l-5 5 5 5" />{b}</span>)}
    </div>
  );
}
export const Icon = ({ d }: { d: string }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;

/** A chat that looks like the one people have on their phone. The bottom row is only for the one they can write in. */
export function Chat({ status = "מחוברת", wall, children, bottom }: { status?: string; wall?: Ref<HTMLDivElement>; children: ReactNode; bottom?: ReactNode }) {
  return (
    <div className={bottom ? "phone live" : "phone"}>
      <div className="bar">
        <span className="face"><Logo /></span>
        <p className="title"><b>מלי</b><small>{status}</small></p>
        <Icon d="M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M15.5 15.5 20 20" />
        <Icon d="M12 5h.01M12 12h.01M12 19h.01" />
      </div>
      <div className="wall talk" ref={wall} {...(bottom && { role: "log", "aria-label": "שיחה לדוגמה עם מלי", tabIndex: 0 })}><span className="day">היום</span>{children}</div>
      {bottom}
    </div>
  );
}
