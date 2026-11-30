import { z } from "zod";
import { authenticate } from "@/lib/auth";
import { db } from "@/lib/db";
import { json, parseBody, route } from "@/lib/http";
import { createMemory } from "@/lib/memories";

/** POST { title, decision, rationale?, project? } — records a decision (used by hooks/scripts). */
export const POST = route(async (req) => {
  const a = await authenticate(req, { scope: "write", via: "api:decisions" });
  const b = await parseBody(req, z.object({ title: z.string().min(1).max(300), decision: z.string().min(1).max(20000), rationale: z.string().max(20000).optional(), project: z.string().max(200).optional(), importance: z.number().int().min(1).max(5).default(3) }));
  let projectId: string | null = null;
  if (b.project) {
    const sql = await db();
    const r = await sql<{ id: string }[]>`SELECT id FROM memories WHERE user_id = ${a.userId} AND kind = 'project' AND (lower(title) = ${b.project.toLowerCase()} OR id::text = ${b.project}) LIMIT 1`;
    projectId = r[0]?.id ?? null;
  }
  const res = await createMemory(a.userId, {
    title: b.title, content: b.decision + (b.rationale ? `\n\nWhy: ${b.rationale}` : ""), kind: "decision", category: "decisions",
    importance: b.importance, project_id: projectId, source: a.via === "token" ? "api" : "manual",
  }, a.via === "token" ? "api" : "user");
  return json(res, 201);
});
