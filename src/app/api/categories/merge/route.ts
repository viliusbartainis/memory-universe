import { z } from "zod";
import { authenticate } from "@/lib/auth";
import { db } from "@/lib/db";
import { HttpError, json, parseBody, route } from "@/lib/http";

/** Merge: move all memories from `sources` into `target`, then delete the source categories. */
export const POST = route(async (req) => {
  const a = await authenticate(req, { sessionOnly: true });
  const b = await parseBody(req, z.object({ sources: z.array(z.string().uuid()).min(1), target: z.string().uuid() }));
  const sources = b.sources.filter((s) => s !== b.target);
  const sql = await db();
  const moved = await sql.begin(async (tx) => {
    const owned = await tx`SELECT id FROM categories WHERE user_id = ${a.userId} AND id = ANY(${[...sources, b.target]}::uuid[])`;
    if (owned.length !== sources.length + 1) throw new HttpError(404, "Category not found");
    const r = await tx`UPDATE memories SET category_id = ${b.target}, updated_at = now() WHERE user_id = ${a.userId} AND category_id = ANY(${sources}::uuid[]) RETURNING id`;
    await tx`DELETE FROM categories WHERE user_id = ${a.userId} AND id = ANY(${sources}::uuid[])`;
    return r.length;
  });
  return json({ ok: true, moved });
});
