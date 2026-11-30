import { authenticate } from "@/lib/auth";
import { HttpError } from "@/lib/http";
import { mcpGet, mcpPost, mcpUnauthorized } from "@/lib/mcp-http";

export const maxDuration = 60;

/** MCP endpoint for clients that can send headers (Claude Code: --header "Authorization: Bearer ..."). */
export async function POST(req: Request) {
  try {
    if (!/^Bearer\s/i.test(req.headers.get("authorization") || "")) return mcpUnauthorized("Missing bearer token");
    const auth = await authenticate(req, { scope: "read", via: "mcp" });
    return mcpPost(req, auth);
  } catch (e) {
    return mcpUnauthorized(e instanceof HttpError ? e.message : "Unauthorized", e instanceof HttpError ? e.status : 401);
  }
}

export const GET = mcpGet;
export async function DELETE() {
  return new Response(null, { status: 405, headers: { allow: "POST" } });
}
