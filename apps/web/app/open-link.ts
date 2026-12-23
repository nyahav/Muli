/** A link from WhatsApp carries a secret after "#". Trades it for a session. */
export async function openLink(): Promise<void> {
  const token = location.hash.slice(1);
  if (!/^[\w-]{22}$/.test(token)) return;
  await fetch("/api/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
  history.replaceState(null, "", location.pathname);
}
