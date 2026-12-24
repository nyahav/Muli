import { type NextRequest, after } from "next/server";
import { answer, store } from "../../../../lib/inbox.ts";
import { isSigned, markRead, readInbound, sendReply } from "../../../../lib/whatsapp.ts";

export const runtime = "nodejs";

// Meta calls this once, when the webhook is registered.
export function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const token = process.env.WA_VERIFY_TOKEN;
  const ok = q.get("hub.mode") === "subscribe" && !!token && q.get("hub.verify_token") === token;
  return ok ? new Response(q.get("hub.challenge")) : new Response("Forbidden", { status: 403 });
}

export async function POST(req: NextRequest) {
  const body = await req.text();
  if (!isSigned(body, req.headers.get("x-hub-signature-256"), process.env.WA_APP_SECRET)) {
    if (!process.env.WA_APP_SECRET) console.error("WA_APP_SECRET is missing from .env.local, so messages are refused");
    return new Response("Bad signature", { status: 401 });
  }
  // If saving fails this returns 500, and Meta sends the message again later.
  for (const message of readInbound(JSON.parse(body), process.env.WA_PHONE_NUMBER_ID)) {
    const saved = await store(message);
    if (!saved) continue;
    after(async () => {
      try {
        const tapped = message.type === "button";
        // "typing…" shows while a text waits. Only cosmetic, so a failure never stops the answer.
        const read = markRead(message.id, !tapped).catch((e) => console.error("Read receipt failed:", e instanceof Error ? e.message : e));
        const reply = await answer(saved, message);
        if (!tapped) await read; // "typing…" must not arrive after the answer
        if (reply) await sendReply(message.from, reply);
        await read;
      } catch (e) {
        console.error(`Message ${saved.messageId} failed:`, e instanceof Error ? e.message : e);
      }
    });
  }
  return new Response("ok");
}
