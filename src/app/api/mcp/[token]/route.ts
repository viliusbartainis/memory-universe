import { authenticateRawToken } from "@/lib/auth";
import { HttpError } from "@/lib/http";
import { mcpGet, mcpPost, mcpUnauthorized } from "@/lib/mcp-http";

export const maxDuration = 60;

/**
 * MCP endpoint with the token in the URL, for clients that cannot send custom headers
 * (claude.ai "Add custom connector"). Treat this URL like a password; revoke the token to disable it.
 */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const auth = await authenticateRawToken((await params).token, "mcp");
    return mcpPost(req, auth);
  } catch (e) {
    return mcpUnauthorized(e instanceof HttpError ? e.message : "Unauthorized", e instanceof HttpError ? e.status : 401);
  }
}

export const GET = mcpGet;
export async function DELETE() {
  return new Response(null, { status: 405, headers: { allow: "POST" } });
}
