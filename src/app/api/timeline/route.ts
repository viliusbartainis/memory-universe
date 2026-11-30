import { authenticate } from "@/lib/auth";
import { db } from "@/lib/db";
import { json, route } from "@/lib/http";

/** Chronological activity: memory revisions (create/update) with titles. */
export const GET = route(async (req) => {
  const a = await authenticate(req, { sessionOnly: true });
  const before = new URL(req.url).searchParams.get("before");
  const sql = await db();
  const events = await sql`
    SELECT r.memory_id, r.version, r.changed_by, r.change_note, r.created_at, m.title, m.category_id, m.kind, m.status
    FROM memory_revisions r JOIN memories m ON m.id = r.memory_id
    WHERE r.user_id = ${a.userId} ${before ? sql`AND r.created_at < ${new Date(before)}` : sql``}
    ORDER BY r.created_at DESC LIMIT 150`;
  return json({ events });
});
