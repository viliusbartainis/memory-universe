import { authenticate } from "@/lib/auth";
import { generateClaudeMd } from "@/lib/exporters";
import { route } from "@/lib/http";

export const GET = route(async (req) => {
  const a = await authenticate(req, { scope: "read", via: "api:claude-md" });
  return new Response(await generateClaudeMd(a.userId, new URL(req.url).origin), { headers: { "content-type": "text/markdown; charset=utf-8", "cache-control": "no-store" } });
});
