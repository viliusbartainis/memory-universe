import { authenticate } from "@/lib/auth";
import { HttpError } from "@/lib/http";
import { handleRpc, SERVER_INFO } from "@/lib/mcp";

export const maxDuration = 60;

function unauthorized(message: string, status = 401) {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32001, message } }), {
    status,
    headers: { "content-type": "application/json", "www-authenticate": 'Bearer realm="memory-universe"' },
  });
}

/** MCP Streamable HTTP endpoint (stateless, JSON responses). */
export async function POST(req: Request) {
  let auth;
  try {
    if (!/^Bearer\s/i.test(req.headers.get("authorization") || "")) return unauthorized("Missing bearer token");
    auth = await authenticate(req, { scope: "read", via: "mcp" });
  } catch (e) {
    return unauthorized(e instanceof HttpError ? e.message : "Unauthorized", e instanceof HttpError ? e.status : 401);
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }
  const batch = Array.isArray(body) ? body : [body];
  const out = (await Promise.all(batch.map((m) => handleRpc(auth, m)))).filter(Boolean);
  if (!out.length) return new Response(null, { status: 202 });
  return Response.json(Array.isArray(body) ? out : out[0]);
}

export async function GET() {
  return new Response(JSON.stringify({ ...SERVER_INFO, transport: "streamable-http", note: "POST JSON-RPC with Authorization: Bearer <token>" }), {
    status: 405,
    headers: { "content-type": "application/json", allow: "POST" },
  });
}

export async function DELETE() {
  return new Response(null, { status: 405, headers: { allow: "POST" } });
}
