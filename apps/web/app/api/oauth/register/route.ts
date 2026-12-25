import { registerClient } from "../../../../lib/agents.ts";

export async function POST(req: Request) {
  const client = registerClient(await req.json().catch(() => null));
  if (!client) return Response.json({ error: "invalid_redirect_uri", error_description: "redirect_uris must be https, or http on localhost" }, { status: 400 });
  return Response.json({
    client_id: client.id, client_name: client.name, redirect_uris: client.redirects, grant_types: ["authorization_code"], response_types: ["code"], token_endpoint_auth_method: "none", scope: "read write",
  }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
