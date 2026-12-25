import { baseUrl } from "../../../../lib/agents.ts";

export const dynamic = "force-dynamic";
/** How an agent asks for permission. */
export function GET() {
  const base = baseUrl();
  return Response.json({
    issuer: base, authorization_endpoint: `${base}/connect/authorize`, token_endpoint: `${base}/api/oauth/token`,
    registration_endpoint: `${base}/api/oauth/register`, revocation_endpoint: `${base}/api/oauth/revoke`,
    response_types_supported: ["code"], grant_types_supported: ["authorization_code"], code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"], revocation_endpoint_auth_methods_supported: ["none"], scopes_supported: ["read", "write"], authorization_response_iss_parameter_supported: true,
  }, { headers: { "Access-Control-Allow-Origin": "*" } });
}
