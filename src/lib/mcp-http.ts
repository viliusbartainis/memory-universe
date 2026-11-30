import type { AuthContext } from "./auth";
import { handleRpc, SERVER_INFO } from "./mcp";

export function mcpUnauthorized(message: string, status = 401) {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32001, message } }), {
    status,
    headers: { "content-type": "application/json", "www-authenticate": 'Bearer realm="memory-universe"' },
  });
}

/** Handles one MCP Streamable HTTP POST (stateless, JSON responses). */
export async function mcpPost(req: Request, auth: AuthContext) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }
  const batch = Array.isArray(body) ? body : [body];
  const out = (await Promise.all(batch.map((m) => handleRpc(auth, m)))).filter(Boolean);
  if (!out.length) return new Response(null, { status: 202 });
  return Response.json(Array.isArray(body) ? out : out[0], { headers: { "cache-control": "no-store" } });
}

export function mcpGet() {
  return new Response(JSON.stringify({ ...SERVER_INFO, transport: "streamable-http", note: "POST JSON-RPC" }), {
    status: 405,
    headers: { "content-type": "application/json", allow: "POST" },
  });
}
