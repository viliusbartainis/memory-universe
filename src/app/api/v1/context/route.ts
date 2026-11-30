import { authenticate } from "@/lib/auth";
import { buildContext } from "@/lib/exporters";
import { json, route } from "@/lib/http";

/** GET /api/v1/context?project=<name>&q=<task>&max_chars=12000&format=md|json */
export const GET = route(async (req) => {
  const a = await authenticate(req, { scope: "read", via: "api:context" });
  const u = new URL(req.url).searchParams;
  const r = await buildContext(a.userId, { project: u.get("project") || undefined, query: u.get("q") || undefined, maxChars: Number(u.get("max_chars")) || undefined });
  if (u.get("format") === "json") return json(r);
  return new Response(r.markdown, { headers: { "content-type": "text/markdown; charset=utf-8", "cache-control": "no-store" } });
});
