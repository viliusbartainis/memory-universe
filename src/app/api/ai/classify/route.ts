import { z } from "zod";
import { authenticate } from "@/lib/auth";
import { db } from "@/lib/db";
import { aiEnabled, classifyMemory } from "@/lib/ai";
import { guessCategorySlug } from "@/lib/categories";
import { json, parseBody, route } from "@/lib/http";

/** Suggests category/kind/tags for a draft memory (AI when configured, rules otherwise). */
export const POST = route(async (req) => {
  const a = await authenticate(req, { sessionOnly: true });
  const b = await parseBody(req, z.object({ title: z.string().max(300), content: z.string().max(20000).default("") }));
  const sql = await db();
  const cats = await sql<{ id: string; name: string; slug: string }[]>`SELECT id, name, slug FROM categories WHERE user_id = ${a.userId} ORDER BY sort`;
  if (aiEnabled()) {
    const r = await classifyMemory({ title: b.title, content: b.content, categories: cats.map((c) => c.name) });
    return json({ category_id: cats.find((c) => c.name === r.category)?.id ?? null, kind: r.kind, tags: r.tags.slice(0, 5), via: "ai" });
  }
  const slug = guessCategorySlug(b);
  return json({ category_id: cats.find((c) => c.slug === slug)?.id ?? null, kind: null, tags: [], via: "rules" });
});
