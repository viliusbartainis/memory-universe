import { z } from "zod";
import { authenticate } from "@/lib/auth";
import { db } from "@/lib/db";
import { HttpError, json, parseBody, route } from "@/lib/http";
import { slugify } from "@/lib/categories";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route<Ctx>(async (req, { params }) => {
  const a = await authenticate(req, { sessionOnly: true });
  const { id } = await params;
  const b = await parseBody(req, z.object({ name: z.string().trim().min(1).max(80).optional(), color: z.string().regex(/^#[0-9a-f]{6}$/i).optional(), description: z.string().max(300).nullable().optional(), sort: z.number().int().optional() }));
  const sql = await db();
  const [cur] = await sql<{ name: string; slug: string; color: string; description: string | null; sort: number }[]>`SELECT name, slug, color, description, sort FROM categories WHERE id = ${id} AND user_id = ${a.userId}`;
  if (!cur) throw new HttpError(404, "Category not found");
  const name = b.name ?? cur.name;
  const slug = b.name ? slugify(b.name) : cur.slug;
  if (slug !== cur.slug) {
    const clash = await sql`SELECT 1 FROM categories WHERE user_id = ${a.userId} AND slug = ${slug} AND id <> ${id}`;
    if (clash.length) throw new HttpError(409, "A category with this name already exists — use merge instead");
  }
  const [c] = await sql`UPDATE categories SET name = ${name}, slug = ${slug}, color = ${b.color ?? cur.color},
    description = ${b.description !== undefined ? b.description : cur.description}, sort = ${b.sort ?? cur.sort}
    WHERE id = ${id} AND user_id = ${a.userId} RETURNING id, name, slug, color, description, sort`;
  return json({ category: c });
});

/** Deleting a category moves its memories to `move_to` (or leaves them uncategorized). Memories are never deleted. */
export const DELETE = route<Ctx>(async (req, { params }) => {
  const a = await authenticate(req, { sessionOnly: true });
  const { id } = await params;
  const moveTo = new URL(req.url).searchParams.get("move_to");
  const sql = await db();
  await sql.begin(async (tx) => {
    if (moveTo) {
      const ok = await tx`SELECT 1 FROM categories WHERE id = ${moveTo} AND user_id = ${a.userId}`;
      if (!ok.length || moveTo === id) throw new HttpError(400, "Invalid target category");
    }
    await tx`UPDATE memories SET category_id = ${moveTo || null}, updated_at = now() WHERE category_id = ${id} AND user_id = ${a.userId}`;
    const r = await tx`DELETE FROM categories WHERE id = ${id} AND user_id = ${a.userId} RETURNING id`;
    if (!r.length) throw new HttpError(404, "Category not found");
  });
  return json({ ok: true });
});
