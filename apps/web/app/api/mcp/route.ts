import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { agentServer } from "../../../lib/agent-tools.ts";
import { baseUrl, readKey, tooFast } from "../../../lib/agents.ts";

const refuse = (status: number, message: string, headers: Record<string, string> = {}) =>
  Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message } }, { status, headers });

/** The door for personal agents. Every request brings its key and stands alone, so nothing is kept between them. */
export async function POST(req: Request) {
  const access = await readKey(req.headers.get("authorization"));
  if (!access) return refuse(401, "Connect to Muli first", { "WWW-Authenticate": `Bearer resource_metadata="${baseUrl()}/.well-known/oauth-protected-resource/api/mcp", scope="read write"` });
  if (tooFast(access.keyId)) return refuse(429, "Too many requests. Try again in a minute.", { "Retry-After": "60" });
  const server = agentServer(access);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true, maxRequestBodySize: 100_000 });
  await server.connect(transport);
  try { return await transport.handleRequest(req); } finally { await server.close(); }
}

const only = () => refuse(405, "Only POST", { Allow: "POST" });
export const GET = only, DELETE = only;
