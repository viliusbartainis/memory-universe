import { z } from "zod";
import { authenticate } from "@/lib/auth";
import { db } from "@/lib/db";
import { HttpError, json, parseBody, route } from "@/lib/http";
import { listCategories } from "@/lib/memories";
import { slugify } from "@/lib/categories";

export const GET = route(async (req) => {
  const a = await authenticate(req);
  return json({ categories: await listCategories(a.userId) });
});

export const POST = route(async (req) => {
  const a = await authenticate(req, { sessionOnly: true });
  const b = await parseBody(req, z.object({ name: z.string().trim().min(1).max(80), color: z.string().regex(/^#[0-9a-f]{6}$/i).default("#a78bfa"), description: z.string().max(300).optional() }));
  const sql = await db();
  const slug = slugify(b.name);
  const exists = await sql`SELECT 1 FROM categories WHERE user_id = ${a.userId} AND slug = ${slug}`;
  if (exists.length) throw new HttpError(409, "A category with this name already exists");
  const [c] = await sql`INSERT INTO categories (user_id, name, slug, color, description, sort)
    VALUES (${a.userId}, ${b.name}, ${slug}, ${b.color}, ${b.description ?? null}, (SELECT coalesce(max(sort), 0) + 1 FROM categories WHERE user_id = ${a.userId}))
    RETURNING id, name, slug, color, description, sort`;
  return json({ category: c }, 201);
});
