import { createHmac, timingSafeEqual } from "node:crypto";

export interface Inbound { id: string; from: string; type: string; text?: string }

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
      for (const m of value?.messages ?? [])
        if (m?.id && m?.from) out.push({ id: m.id, from: m.from, type: m.type ?? "unknown", text: m.text?.body });
    }
  return out;
}

export async function sendText(to: string, body: string): Promise<void> {
  const url = `${process.env.WA_API_BASE ?? "https://graph.facebook.com"}/${process.env.WA_API_VERSION ?? "v23.0"}/${process.env.WA_PHONE_NUMBER_ID}/messages`;
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.WA_ACCESS_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { body: body.slice(0, 4096) } }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const error = ((await res.json().catch(() => null)) as any)?.error;
    throw new Error(`WhatsApp send failed: ${res.status} code ${error?.code ?? "?"} ${error?.type ?? ""}`);
  }
}
