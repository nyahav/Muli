// Sets the bot's WhatsApp profile picture to our logo, for everyone who chats with it.
// Run it again after moving to another phone number: npm run wa:picture
import { readFile } from "node:fs/promises";

const base = `https://graph.facebook.com/${process.env.WA_API_VERSION ?? "v23.0"}`;
const token = process.env.WA_ACCESS_TOKEN, phone = process.env.WA_PHONE_NUMBER_ID;
if (!token || !phone) throw new Error("WA_ACCESS_TOKEN or WA_PHONE_NUMBER_ID is missing from .env.local");

async function call(path: string, init: RequestInit = {}, scheme = "Bearer"): Promise<any> {
  const res = await fetch(base + path, { ...init, headers: { Authorization: `${scheme} ${token}`, ...init.headers }, signal: AbortSignal.timeout(30_000) });
  const body: any = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${path.split("?")[0]} failed: ${res.status} ${body?.error?.message ?? ""}`);
  return body;
}

const picture = await readFile(new URL("../apps/web/public/muli.png", import.meta.url));
const app = await call("/app?fields=id");
const upload = await call(`/${app.id}/uploads?file_name=muli.png&file_length=${picture.length}&file_type=image/png`, { method: "POST" });
const { h } = await call(`/${upload.id}`, { method: "POST", headers: { file_offset: "0" }, body: picture }, "OAuth");
await call(`/${phone}/whatsapp_business_profile`, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messaging_product: "whatsapp", profile_picture_handle: h }),
});
const { data } = await call(`/${phone}/whatsapp_business_profile?fields=profile_picture_url`);
console.log(data?.[0]?.profile_picture_url ? "The profile picture is set." : "Sent, but WhatsApp doesn't show a picture yet.");
