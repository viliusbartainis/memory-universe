import { authenticate } from "@/lib/auth";
import { db } from "@/lib/db";
import { json, route } from "@/lib/http";

export const GET = route(async (req) => {
  const a = await authenticate(req, { sessionOnly: true });
  const sql = await db();
  return json({ imports: await sql`SELECT id, source, title, summary, stats, status, created_at FROM imports WHERE user_id = ${a.userId} ORDER BY created_at DESC LIMIT 50` });
});
