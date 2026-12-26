import { createHmac, timingSafeEqual } from "node:crypto";
import { cleanName } from "./lists.ts";
import type { Reply } from "./muli.ts";

/** "name" is from their WhatsApp profile. "muli" is the number they wrote to, for invitation links. */
export interface Inbound { id: string; from: string; type: string; text?: string; name?: string; muli?: string }

/** True only when Meta signed exactly these bytes with our app secret. */
export function isSigned(body: string, header: string | null, secret: string | undefined): boolean {
  if (!secret || !header) return false;
  const want = Buffer.from(`sha256=${createHmac("sha256", secret).update(body, "utf8").digest("hex")}`);
  const got = Buffer.from(header);
  return want.length === got.length && timingSafeEqual(want, got);
}

export function readInbound(payload: any, phoneNumberId: string | undefined): Inbound[] {
  const out: Inbound[] = [];
  for (const entry of payload?.entry ?? [])
    for (const { value } of entry?.changes ?? []) {
      if (value?.metadata?.phone_number_id !== phoneNumberId) continue;
      const muli = String(value.metadata.display_phone_number ?? "").replace(/\D/g, "");
      for (const m of value?.messages ?? [])
        if (m?.id && m?.from) {
          const tapped = m.interactive?.button_reply?.id ?? m.interactive?.list_reply?.id;
          const name = cleanName(value.contacts?.find((c: any) => c?.wa_id === m.from)?.profile?.name);
          out.push({ id: m.id, from: m.from, type: tapped ? "button" : (m.type ?? "unknown"), text: tapped ?? m.text?.body, ...(name && { name }), ...(muli && { muli }) });
        }
    }
  return out;
}

/** Sends the text with a menu, answer buttons or a button to a page, or with a plain link when a button can't be used. */
export async function sendReply(to: string, reply: Reply): Promise<void> {
  await sendAnswer(to, reply);
  if (reply.forward) await send(to, { type: "text", text: { body: reply.forward } });
}

async function sendAnswer(to: string, { text, link, buttons, menu }: Reply): Promise<void> {
  if ((link || buttons?.length || menu) && text.length <= 1024) { // WhatsApp's limit for text above a button
    const interactive = buttons?.length
      ? { type: "button", body: { text }, action: { buttons: buttons.map((reply) => ({ type: "reply", reply })) } }
      : menu ? { type: "list", body: { text }, action: { button: menu.button, sections: [{ rows: menu.rows }] } }
      : { type: "cta_url", body: { text }, action: { name: "cta_url", parameters: { display_text: link!.includes("/recipes#") ? "לכל המתכונים" : link!.includes("/deals#") ? "לכל המבצעים" : link!.includes("/week#") ? "לפתוח את התוכנית" : link!.includes("/history#") ? "לקניות שלי" : link!.includes("/settings#") ? "להגדרות" : link!.includes("/connect#") ? "איך מחברים" : "לפתוח את הרשימה", url: link } } };
    try {
      return await send(to, { type: "interactive", interactive });
    } catch (e) {
      console.error("Button message refused, sending a plain link:", e instanceof Error ? e.message : e);
    }
  }
  const tail = link ? `\n\nלדף: ${link}` : "";
  await send(to, { type: "text", text: { body: text.slice(0, 4096 - tail.length) + tail } });
}

/** Blue ticks, and "typing…" until the answer arrives (WhatsApp hides it after 25 seconds). */
export const markRead = (messageId: string, typing: boolean): Promise<void> =>
  call({ status: "read", message_id: messageId, ...(typing && { typing_indicator: { type: "text" } }) }, 2_000);

const send = (to: string, message: object): Promise<void> => call({ to, ...message }, 15_000);

async function call(message: object, timeout: number): Promise<void> {
  const url = `${process.env.WA_API_BASE ?? "https://graph.facebook.com"}/${process.env.WA_API_VERSION ?? "v23.0"}/${process.env.WA_PHONE_NUMBER_ID}/messages`;
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.WA_ACCESS_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", ...message }),
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) {
    const error = ((await res.json().catch(() => null)) as any)?.error;
    throw new Error(`WhatsApp call failed: ${res.status} code ${error?.code ?? "?"} ${error?.type ?? ""}`);
  }
}
