import { z } from "zod";
import { authenticate } from "@/lib/auth";
import { db } from "@/lib/db";
import { answerFromMemories } from "@/lib/ai";
import { json, parseBody, route } from "@/lib/http";
import { searchMemories } from "@/lib/search";
import { keywords, MEMORY_COLUMNS } from "@/lib/memories";
import type { Memory } from "@/lib/types";

export const maxDuration = 120;

export const GET = route(async (req) => {
  const a = await authenticate(req, { sessionOnly: true });
  const sql = await db();
  const messages = await sql`SELECT id, role, content, memory_ids, created_at FROM (
    SELECT * FROM chat_messages WHERE user_id = ${a.userId} ORDER BY created_at DESC LIMIT 100) t ORDER BY created_at`;
  return json({ messages });
});

export const DELETE = route(async (req) => {
  const a = await authenticate(req, { sessionOnly: true });
  const sql = await db();
  await sql`DELETE FROM chat_messages WHERE user_id = ${a.userId}`;
  return json({ ok: true });
});

/** Intent hints → extra retrieval so broad questions ("what are my goals?") still find the right memories. */
const INTENTS: [RegExp, string][] = [
  [/goal|tiksl/i, "goal"],
  [/task|užduot|uzduot|work on next|daryti toliau|next/i, "task"],
  [/decision|sprendim|nusprend/i, "decision"],
  [/project|projekt/i, "project"],
  [/prefer|pomėg|patinka|working method|darbo metod|kaip.*dirb/i, "preference"],
  [/instruction|instrukc/i, "instruction"],
  [/idea|idėj|idej/i, "idea"],
];

export const POST = route(async (req) => {
  const a = await authenticate(req, { sessionOnly: true });
  const { message } = await parseBody(req, z.object({ message: z.string().trim().min(1).max(4000) }));
  const sql = await db();

  const found = new Map<string, Memory & { score?: number }>();
  const add = (rows: Memory[]) => rows.forEach((r) => !found.has(r.id) && found.set(r.id, r));

  // 1) keyword/semantic search on the question
  add((await searchMemories(a.userId, { q: keywords(message, 8).join(" ") || message, limit: 25 })).results);
  add((await searchMemories(a.userId, { q: message, limit: 15 })).results);
  // 2) intent-based retrieval
  for (const [re, kind] of INTENTS) if (re.test(message)) {
    add(await sql<Memory[]>`SELECT ${sql.unsafe(MEMORY_COLUMNS)} FROM memories WHERE user_id = ${a.userId} AND kind = ${kind} AND status <> 'archived' ORDER BY importance DESC, updated_at DESC LIMIT 25`);
  }
  if (/outdated|pasen|contradict|prieštar/i.test(message)) {
    add(await sql<Memory[]>`SELECT ${sql.unsafe(MEMORY_COLUMNS)} FROM memories WHERE user_id = ${a.userId} AND (status IN ('outdated','assumption') OR updated_at < now() - interval '90 days') ORDER BY updated_at LIMIT 40`);
  }
  // 3) broad questions: core identity + most important memories
  if (found.size < 12 || /about me|apie mane|know about|žinai/i.test(message)) {
    add(await sql<Memory[]>`SELECT ${sql.unsafe(MEMORY_COLUMNS)} FROM memories WHERE user_id = ${a.userId} AND status <> 'archived' ORDER BY importance DESC, updated_at DESC LIMIT 40`);
  }
  const memories = [...found.values()].slice(0, 80);
  const cats = new Map((await sql<{ id: string; name: string }[]>`SELECT id, name FROM categories WHERE user_id = ${a.userId}`).map((c) => [c.id, c.name]));

  const history = await sql<{ role: "user" | "assistant"; content: string }[]>`
    SELECT role, content FROM (SELECT role, content, created_at FROM chat_messages WHERE user_id = ${a.userId} ORDER BY created_at DESC LIMIT 8) t ORDER BY created_at`;
  await sql`INSERT INTO chat_messages (user_id, role, content) VALUES (${a.userId}, 'user', ${message})`;

  const res = await answerFromMemories({
    question: message,
    history,
    today: new Date().toISOString().slice(0, 10),
    memories: memories.map((m) => ({
      id: m.id, title: m.title, content: m.content.slice(0, 1500), category: m.category_id ? cats.get(m.category_id) ?? null : null,
      kind: m.kind, status: m.status, importance: m.importance, updated_at: new Date(m.updated_at).toISOString(), task_status: m.task_status,
    })),
  });
  const valid = res.used_memory_ids.filter((id) => found.has(id));
  const content = res.answer + (res.missing_info ? `\n\n_Missing: ${res.missing_info}_` : "");
  const [msg] = await sql`INSERT INTO chat_messages (user_id, role, content, memory_ids) VALUES (${a.userId}, 'assistant', ${content}, ${valid})
    RETURNING id, role, content, memory_ids, created_at`;
  return json({
    message: msg,
    used: valid.map((id) => { const m = found.get(id)!; return { id, title: m.title, category_id: m.category_id, status: m.status }; }),
    retrieved: memories.length,
  });
});
