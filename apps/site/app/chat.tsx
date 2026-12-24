import { Fragment } from "react";

/** WhatsApp's *bold*, and one line under the other. */
export function Said({ text }: { text: string }) {
  return <>{text.split("\n").map((line, i) => <Fragment key={i}>{i > 0 && <br />}{line.split("*").map((part, j) => j % 2 ? <b key={j}>{part}</b> : part)}</Fragment>)}</>;
}
export interface Message { me?: boolean; who?: string; text: string; buttons?: string[]; link?: string }
export function Bubble({ me, who, text, buttons, link }: Message) {
  return (
    <div className={me ? "said me" : "said"}>
      {who && <small>{who}</small>}
      <p><Said text={text} /></p>
      {link && <span className="tap">{link}</span>}
      {buttons?.map((b) => <span key={b} className="tap">{b}</span>)}
    </div>
  );
}
