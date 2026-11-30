import { db } from "./db";
import { HttpError } from "./http";
import { createMemory, findDuplicates, MEMORY_COLUMNS, updateMemory } from "./memories";
import { aiEnabled, extractMemories, type ExtractedMemory } from "./ai";
import { parseMarkdownMemories, conversationToText, type ParsedConversation } from "./parsers";
import { MEMORY_KINDS, MEMORY_STATUSES, type Memory, type MemoryKind } from "./types";

const CHUNK = 60_000;
const MAX_TOTAL = 600_000;

function chunkText(text: string) {
  const chunks: string[] = [];
  let i = 0;
  while (i < text.length) {
    let end = Math.min(text.length, i + CHUNK);
    if (end < text.length) {
      const br = text.lastIndexOf("\n\n", end);
      if (br > i + CHUNK / 2) end = br;
    }
    chunks.push(text.slice(i, end));
    i = end;
  }
  return chunks;
}

/** Import conversations with AI extraction. Extracted items become suggestions for review — nothing is written silently. */
export async function importConversations(userId: string, conversations: ParsedConversation[], source: string) {
  if (!aiEnabled()) throw new HttpError(503, "AI extraction needs ANTHROPIC_API_KEY. Use Markdown/JSON import, or save as a raw note.");
  const sql = await db();
  const totalChars = conversations.reduce((n, c) => n + conversationToText(c).length, 0);
  if (totalChars > MAX_TOTAL) throw new HttpError(413, `Selection is too large (${Math.round(totalChars / 1000)}k chars). Select fewer conversations (max ${MAX_TOTAL / 1000}k).`);

  const categories = (await sql<{ name: string }[]>`SELECT name FROM categories WHERE user_id = ${userId} ORDER BY sort`).map((c) => c.name);
  const existing = await sql<{ id: string; title: string; content: string }[]>`
    SELECT id, title, content FROM memories WHERE user_id = ${userId} AND status <> 'archived'
    ORDER BY importance DESC, updated_at DESC LIMIT 200`;

  const [imp] = await sql<{ id: string }[]>`
    INSERT INTO imports (user_id, source, title, status) VALUES (${userId}, ${source},
      ${conversations.length === 1 ? conversations[0].title : `${conversations.length} conversations`}, 'processing') RETURNING id`;

  const summaries: string[] = [];
  let suggested = 0;
  try {
    for (const conv of conversations) {
      for (const [ci, chunk] of chunkText(conversationToText(conv)).entries()) {
        const res = await extractMemories({ text: chunk, title: conv.title + (ci ? ` (part ${ci + 1})` : ""), categories, existing });
        if (res.summary?.trim()) summaries.push(`### ${conv.title}\n${res.summary.trim()}`);
        for (const m of res.memories) {
          await createSuggestionFromExtraction(userId, imp.id, m, conv.title);
          suggested++;
        }
      }
    }
    const summary = summaries.join("\n\n");
    await sql`UPDATE imports SET status = 'done', summary = ${summary}, stats = ${sql.json({ conversations: conversations.length, chars: totalChars, suggestions: suggested })} WHERE id = ${imp.id}`;
    return { import_id: imp.id, suggestions: suggested, summary };
  } catch (e) {
    await sql`UPDATE imports SET status = 'failed', summary = ${summaries.join("\n\n")}, stats = ${sql.json({ suggestions: suggested, error: e instanceof Error ? e.message : "error" })} WHERE id = ${imp.id}`;
    throw e;
  }
}

async function createSuggestionFromExtraction(userId: string, importId: string, m: ExtractedMemory, convTitle: string) {
  const sql = await db();
  let existingId = m.existing_id && /^[0-9a-f-]{36}$/i.test(m.existing_id) ? m.existing_id : null;
  if (existingId) {
    const ok = await sql`SELECT 1 FROM memories WHERE id = ${existingId} AND user_id = ${userId}`;
    if (!ok.length) existingId = null;
  }
  let type: "new" | "update" | "duplicate" | "contradiction" = existingId ? m.relation : "new";
  if (type === "new") {
    const dups = await findDuplicates(sql, userId, { title: m.title, content: m.content });
    if (dups.length) { type = "duplicate"; existingId = dups[0].id; }
  }
  const memory = {
    title: m.title,
    content: m.content,
    category: m.category,
    kind: (MEMORY_KINDS as readonly string[]).includes(m.kind) ? m.kind : "note",
    importance: Math.min(5, Math.max(1, m.importance || 3)),
    tags: m.tags.slice(0, 10),
    status: m.status === "confirmed" ? "confirmed" : "assumption",
    source: `import: ${convTitle}`.slice(0, 200),
  };
  const label = { new: "New memory", update: "Update", duplicate: "Already known", contradiction: "Contradiction" }[type];
  await sql`INSERT INTO suggestions (user_id, type, title, detail, payload, memory_ids, import_id)
    VALUES (${userId}, ${type}, ${`${label}: ${m.title}`.slice(0, 300)}, ${m.evidence ? `“${m.evidence.slice(0, 400)}”` : null},
            ${sql.json({ memory, existing_id: existingId, evidence: m.evidence })}, ${existingId ? [existingId] : []}, ${importId})`;
}

/** Markdown import writes memories directly (it is the user's own authored content), skipping exact duplicates. */
export async function importMarkdown(userId: string, md: string, fileName = "notes.md") {
  const sql = await db();
  const parsed = parseMarkdownMemories(md, fileName.replace(/\.(md|markdown|txt)$/i, ""));
  if (!parsed.length) throw new HttpError(400, "No content found in the Markdown file.");
  if (parsed.length > 2000) throw new HttpError(413, "Too many sections (max 2000 per import).");
  let created = 0, skipped = 0;
  const [imp] = await sql<{ id: string }[]>`INSERT INTO imports (user_id, source, title, status) VALUES (${userId}, 'markdown', ${fileName}, 'processing') RETURNING id`;
  for (const p of parsed) {
    const exact = await sql`SELECT 1 FROM memories WHERE user_id = ${userId} AND lower(title) = ${p.title.toLowerCase()} AND content = ${p.content}`;
    if (exact.length) { skipped++; continue; }
    await createMemory(userId, {
      title: p.title,
      content: p.content,
      category: p.category,
      tags: p.tags,
      importance: p.importance ?? 3,
      kind: (MEMORY_KINDS as readonly string[]).includes(p.kind || "") ? (p.kind as MemoryKind) : "note",
      status: (MEMORY_STATUSES as readonly string[]).includes(p.status || "") ? (p.status as Memory["status"]) : "confirmed",
      source: `import: ${fileName}`.slice(0, 200),
    }, "import");
    created++;
  }
  await sql`UPDATE imports SET status = 'done', stats = ${sql.json({ created, skipped })} WHERE id = ${imp.id}`;
  return { created, skipped };
}

interface ExportFile {
  format?: string;
  categories?: { id: string; name: string; slug: string; color: string; description?: string | null }[];
  memories?: (Partial<Memory> & { category?: string })[];
  links?: { source_id: string; target_id: string; kind: string; strength: number; auto: boolean }[];
}

/** Restores/merges a Memory Universe JSON export. Existing ids are kept; new ids are remapped. */
export async function importJSON(userId: string, data: ExportFile, opts: { reason?: string } = {}) {
  if (data.format !== "memory-universe" || !Array.isArray(data.memories)) throw new HttpError(400, "Not a Memory Universe JSON export.");
  const sql = await db();
  for (const c of data.categories || []) {
    await sql`INSERT INTO categories (user_id, name, slug, color, description)
      VALUES (${userId}, ${c.name}, ${c.slug}, ${c.color || "#a78bfa"}, ${c.description ?? null}) ON CONFLICT (user_id, slug) DO NOTHING`;
  }
  const idMap = new Map<string, string>();
  let created = 0, skipped = 0;
  // projects first so project_id can be remapped
  const mems = [...data.memories].sort((a, b) => (a.kind === "project" ? -1 : 0) - (b.kind === "project" ? -1 : 0));
  for (const m of mems) {
    if (!m.title) continue;
    const exists = m.id ? await sql<{ id: string }[]>`SELECT id FROM memories WHERE user_id = ${userId} AND (id::text = ${m.id} OR (lower(title) = ${m.title.toLowerCase()} AND content = ${m.content ?? ""}))` : [];
    if (exists.length) { if (m.id) idMap.set(m.id, exists[0].id); skipped++; continue; }
    const { memory } = await createMemory(userId, {
      title: m.title,
      content: m.content ?? "",
      category: m.category ?? undefined,
      project_id: m.project_id && idMap.get(m.project_id) ? idMap.get(m.project_id) : null,
      kind: (MEMORY_KINDS as readonly string[]).includes(m.kind || "") ? m.kind : "note",
      status: (MEMORY_STATUSES as readonly string[]).includes(m.status || "") ? m.status : "confirmed",
      importance: m.importance ?? 3,
      tags: m.tags ?? [],
      source: m.source ?? "import: json",
      task_status: m.task_status ?? null,
      due_at: m.due_at ? new Date(m.due_at).toISOString() : null,
    }, "import", { skipLinking: true });
    if (m.id) idMap.set(m.id, memory.id);
    created++;
  }
  let links = 0;
  for (const l of data.links || []) {
    const s = idMap.get(l.source_id), t = idMap.get(l.target_id);
    if (!s || !t || s === t) continue;
    const r = await sql`INSERT INTO memory_links (user_id, source_id, target_id, kind, strength, auto)
      VALUES (${userId}, ${s}, ${t}, ${l.kind || "related"}, ${l.strength ?? 0.5}, ${l.auto ?? true}) ON CONFLICT DO NOTHING RETURNING id`;
    links += r.length;
  }
  await sql`INSERT INTO imports (user_id, source, title, stats) VALUES (${userId}, 'json', ${opts.reason || "JSON import"}, ${sql.json({ created, skipped, links })})`;
  return { created, skipped, links };
}

// ---------- Suggestions ----------

export async function resolveSuggestion(userId: string, id: string, action: "accept" | "dismiss", edits?: Record<string, unknown>) {
  const sql = await db();
  const [s] = await sql<{ id: string; type: string; payload: Record<string, unknown>; memory_ids: string[]; status: string }[]>`
    SELECT id, type, payload, memory_ids, status FROM suggestions WHERE id = ${id} AND user_id = ${userId}`;
  if (!s) throw new HttpError(404, "Suggestion not found");
  if (s.status !== "pending") throw new HttpError(409, "Suggestion already resolved");
  let result: unknown = null;
  if (action === "accept") {
    const p = s.payload as { memory?: Record<string, unknown>; existing_id?: string; memory_id?: string; changes?: Record<string, unknown>; action?: string };
    if (s.type === "new" || (s.type === "duplicate" && p.memory && edits?.force_new)) {
      result = await createMemory(userId, { ...(p.memory as object), ...(edits?.memory as object) } as never, "ai");
    } else if ((s.type === "update" || s.type === "contradiction") && p.memory && p.existing_id) {
      // replace the existing memory content with the newer statement; old version stays in revision history
      const m = { ...(p.memory as Record<string, unknown>), ...(edits?.memory as object) };
      result = await updateMemory(userId, p.existing_id, {
        title: m.title as string, content: m.content as string, change_note: `Accepted ${s.type} from import`,
      }, "user");
    } else if (s.type === "update" && p.memory_id && p.changes) {
      const c = p.changes as Record<string, unknown>;
      result = await updateMemory(userId, p.memory_id, {
        title: c.title as string, content: c.content as string, category_id: (c.category_id as string) ?? null,
        kind: c.kind as never, status: c.status as never, importance: c.importance as number, tags: c.tags as string[],
        task_status: (c.task_status as never) ?? null, project_id: (c.project_id as string) ?? null,
        change_note: `Approved change requested via ${String(s.payload.changed_by ?? "automation")}`,
      }, "user");
    } else if (s.type === "outdated") {
      for (const mid of s.memory_ids) await updateMemory(userId, mid, { status: "outdated", change_note: "Marked outdated after review" }, "user").catch(() => null);
    } else if (s.type === "duplicate" && s.memory_ids.length >= 2 && !p.memory) {
      // keep the oldest memory, archive the newer duplicate(s)
      const rows = await sql<{ id: string }[]>`SELECT id FROM memories WHERE id = ANY(${s.memory_ids}::uuid[]) AND user_id = ${userId} ORDER BY created_at ASC`;
      for (const r of rows.slice(1)) await updateMemory(userId, r.id, { status: "archived", change_note: "Archived as duplicate" }, "user").catch(() => null);
    } else if (s.type === "contradiction" && !p.memory) {
      // accepting a contradiction review means: mark the older memories as outdated
      const rows = await sql<{ id: string }[]>`SELECT id FROM memories WHERE id = ANY(${s.memory_ids}::uuid[]) AND user_id = ${userId} ORDER BY updated_at DESC`;
      for (const r of rows.slice(1)) await updateMemory(userId, r.id, { status: "outdated", change_note: "Superseded (contradiction review)" }, "user");
    }
  }
  await sql`UPDATE suggestions SET status = ${action === "accept" ? "accepted" : "dismissed"} WHERE id = ${id}`;
  return { ok: true, result };
}

// ---------- Backups ----------

export async function createBackup(userId: string, reason = "manual") {
  const { exportJSON } = await import("./exporters");
  const data = await exportJSON(userId);
  const sql = await db();
  const [b] = await sql<{ id: string; created_at: string }[]>`
    INSERT INTO backups (user_id, reason, data) VALUES (${userId}, ${reason}, ${sql.json(data as never)}) RETURNING id, created_at`;
  // retention: keep the 30 most recent backups
  await sql`DELETE FROM backups WHERE user_id = ${userId} AND id NOT IN (
    SELECT id FROM backups WHERE user_id = ${userId} ORDER BY created_at DESC LIMIT 30)`;
  return { ...b, memories: data.memories.length };
}

/** Daily automatic backup, triggered lazily when the app is used. */
export async function ensureDailyBackup(userId: string) {
  const sql = await db();
  const recent = await sql`SELECT 1 FROM backups WHERE user_id = ${userId} AND reason = 'auto-daily' AND created_at > now() - interval '24 hours' LIMIT 1`;
  if (recent.length) return null;
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM memories WHERE user_id = ${userId}`;
  if (!n) return null;
  return createBackup(userId, "auto-daily");
}

export { MEMORY_COLUMNS };
