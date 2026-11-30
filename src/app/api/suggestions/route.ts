import { authenticate } from "@/lib/auth";
import { db } from "@/lib/db";
import { json, route } from "@/lib/http";

export const GET = route(async (req) => {
  const a = await authenticate(req, { sessionOnly: true });
  const status = new URL(req.url).searchParams.get("status") || "pending";
  const sql = await db();
  const suggestions = await sql`SELECT id, type, title, detail, payload, memory_ids, import_id, status, created_at
    FROM suggestions WHERE user_id = ${a.userId} AND status = ${status} ORDER BY created_at DESC LIMIT 300`;
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM suggestions WHERE user_id = ${a.userId} AND status = 'pending'`;
  return json({ suggestions, pending: n });
});
