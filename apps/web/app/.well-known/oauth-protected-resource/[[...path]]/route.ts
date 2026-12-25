import { baseUrl, mcpUrl } from "../../../../lib/agents.ts";

export const dynamic = "force-dynamic";
/** Tells an agent where to ask for permission. */
export const GET = () => Response.json({
  resource: mcpUrl(), resource_name: "מלי", authorization_servers: [baseUrl()], scopes_supported: ["read", "write"], bearer_methods_supported: ["header"],
}, { headers: { "Access-Control-Allow-Origin": "*" } });
