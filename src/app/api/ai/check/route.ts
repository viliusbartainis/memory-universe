import { authenticate } from "@/lib/auth";
import { db } from "@/lib/db";
import { reviewConsistency } from "@/lib/ai";
import { json, route } from "@/lib/http";

export const maxDuration = 300;

/** Runs an AI consistency review over memories; findings become suggestions for approval. */
export const POST = route(async (req) => {
  const a = await authenticate(req, { sessionOnly: true });
  const sql = await db();
  const memories = await sql<{ id: string; title: string; content: string; status: string; updated_at: string; category: string | null }[]>`
    SELECT m.id, m.title, m.content, m.status, m.updated_at::text, c.name AS category FROM memories m LEFT JOIN categories c ON c.id = m.category_id
    WHERE m.user_id = ${a.userId} AND m.status IN ('confirmed', 'assumption') ORDER BY m.importance DESC, m.updated_at DESC LIMIT 400`;
  if (memories.length < 2) return json({ issues: 0, message: "Not enough memories to review." });
  const ids = new Set(memories.map((m) => m.id));
  const res = await reviewConsistency({ memories, today: new Date().toISOString().slice(0, 10) });
  let created = 0;
  for (const issue of res.issues) {
    const mids = issue.memory_ids.filter((id) => ids.has(id));
    if (!mids.length) continue;
    const dup = await sql`SELECT 1 FROM suggestions WHERE user_id = ${a.userId} AND status = 'pending' AND type = ${issue.type} AND memory_ids @> ${mids}::uuid[] AND memory_ids <@ ${mids}::uuid[]`;
    if (dup.length) continue;
    const titles = memories.filter((m) => mids.includes(m.id)).map((m) => `“${m.title}”`).join(" vs ");
    await sql`INSERT INTO suggestions (user_id, type, title, detail, memory_ids, payload)
      VALUES (${a.userId}, ${issue.type}, ${`${issue.type[0].toUpperCase() + issue.type.slice(1)}: ${titles}`.slice(0, 300)},
              ${issue.explanation}, ${mids}, ${sql.json({ suggested_fix: issue.suggested_fix })})`;
    created++;
  }
  return json({ issues: created, reviewed: memories.length });
});
