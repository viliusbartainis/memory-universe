import { z } from "zod";
import { db } from "./db";
import { HttpError } from "./http";
import { guessCategorySlug } from "./categories";
import { embed, embeddingsEnabled, cosine, memoryEmbeddingText } from "./embeddings";
import {
  MEMORY_KINDS, MEMORY_STATUSES, TASK_STATUSES,
  type ChangedBy, type Memory, type MemoryLink, type Category,
} from "./types";

type Sql = Awaited<ReturnType<typeof db>>;

export const MEMORY_COLUMNS =
  "id, title, content, category_id, project_id, kind, status, importance, tags, source, task_status, due_at, version, created_at, updated_at";

export const memoryInput = z.object({
  title: z.string().trim().min(1).max(300),
  content: z.string().max(100_000).default(""),
  category_id: z.string().uuid().nullable().optional(),
  category: z.string().max(100).optional(), // name or slug, resolved server-side
  project_id: z.string().uuid().nullable().optional(),
  kind: z.enum(MEMORY_KINDS).default("note"),
  status: z.enum(MEMORY_STATUSES).default("confirmed"),
  importance: z.coerce.number().int().min(1).max(5).default(3),
  tags: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  source: z.string().max(200).default("manual"),
  task_status: z.enum(TASK_STATUSES).nullable().optional(),
  due_at: z.string().datetime({ offset: true }).nullable().optional().or(z.literal("").transform(() => null)),
});
export type MemoryInput = z.input<typeof memoryInput>;

// Explicit optional fields WITHOUT defaults: `memoryInput.partial()` would keep `.default()` values
// and silently reset kind/status/importance/tags/source on partial updates.
export const memoryPatch = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  content: z.string().max(100_000).optional(),
  category_id: z.string().uuid().nullable().optional(),
  category: z.string().max(100).optional(),
  project_id: z.string().uuid().nullable().optional(),
  kind: z.enum(MEMORY_KINDS).optional(),
  status: z.enum(MEMORY_STATUSES).optional(),
  importance: z.coerce.number().int().min(1).max(5).optional(),
  tags: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
  task_status: z.enum(TASK_STATUSES).nullable().optional(),
  due_at: z.string().datetime({ offset: true }).nullable().optional().or(z.literal("").transform(() => null)),
  change_note: z.string().max(500).optional(),
  expected_version: z.number().int().optional(),
});
export type MemoryPatch = z.input<typeof memoryPatch>;

function normalizeTags(tags: string[]) {
  return [...new Set(tags.map((t) => t.toLowerCase().replace(/^#/, "").trim()).filter(Boolean))];
}

export async function resolveCategoryId(sql: Sql, userId: string, ref?: string | null): Promise<string | null> {
  if (!ref) return null;
  const rows = await sql<{ id: string }[]>`
    SELECT id FROM categories WHERE user_id = ${userId}
      AND (id::text = ${ref} OR slug = ${ref.toLowerCase()} OR lower(name) = ${ref.toLowerCase()}) LIMIT 1`;
  return rows[0]?.id ?? null;
}

async function autoCategory(sql: Sql, userId: string, m: { title: string; content: string; kind?: Memory["kind"]; tags?: string[] }) {
  const slug = guessCategorySlug(m);
  return slug ? resolveCategoryId(sql, userId, slug) : null;
}

function snapshot(m: Memory) {
  const { title, content, category_id, project_id, kind, status, importance, tags, task_status, due_at, source } = m;
  return { title, content, category_id, project_id, kind, status, importance, tags, task_status, due_at, source };
}

async function assertOwnedMemory(sql: Sql, userId: string, id: string | null | undefined) {
  if (!id) return;
  const r = await sql`SELECT 1 FROM memories WHERE id = ${id} AND user_id = ${userId}`;
  if (!r.length) throw new HttpError(400, "Referenced project does not exist");
}

export async function createMemory(
  userId: string,
  raw: MemoryInput,
  changedBy: ChangedBy = "user",
  opts: { skipLinking?: boolean } = {},
) {
  const input = memoryInput.parse(raw);
  const sql = await db();
  let categoryId = input.category_id ?? (await resolveCategoryId(sql, userId, input.category));
  if (!categoryId) categoryId = await autoCategory(sql, userId, input);
  else {
    const ok = await sql`SELECT 1 FROM categories WHERE id = ${categoryId} AND user_id = ${userId}`;
    if (!ok.length) throw new HttpError(400, "Unknown category");
  }
  await assertOwnedMemory(sql, userId, input.project_id);
  const tags = normalizeTags(input.tags);
  const taskStatus = input.task_status ?? (input.kind === "task" || input.kind === "goal" ? "open" : null);

  const [mem] = await sql<Memory[]>`
    INSERT INTO memories (user_id, title, content, category_id, project_id, kind, status, importance, tags, source, task_status, due_at)
    VALUES (${userId}, ${input.title}, ${input.content}, ${categoryId}, ${input.project_id ?? null}, ${input.kind},
            ${input.status}, ${input.importance}, ${tags}, ${input.source}, ${taskStatus}, ${input.due_at ?? null})
    RETURNING ${sql.unsafe(MEMORY_COLUMNS)}`;
  await sql`INSERT INTO memory_revisions (memory_id, user_id, version, snapshot, changed_by, change_note)
            VALUES (${mem.id}, ${userId}, 1, ${sql.json(snapshot(mem))}, ${changedBy}, 'Created')`;

  let duplicates: { id: string; title: string; score: number }[] = [];
  if (!opts.skipLinking) {
    await updateEmbedding(sql, mem);
    await autoLink(sql, userId, mem);
    duplicates = await findDuplicates(sql, userId, mem);
    if (duplicates.length) {
      await sql`INSERT INTO suggestions (user_id, type, title, detail, memory_ids, payload)
        VALUES (${userId}, 'duplicate', ${`Possible duplicate: “${mem.title}”`},
                ${`Looks similar to: ${duplicates.map((d) => `“${d.title}”`).join(", ")}`},
                ${[mem.id, ...duplicates.map((d) => d.id)]}, ${sql.json({ scores: duplicates })})`;
    }
  }
  return { memory: mem, duplicates };
}

export async function getMemory(userId: string, id: string) {
  const sql = await db();
  const rows = await sql<Memory[]>`SELECT ${sql.unsafe(MEMORY_COLUMNS)} FROM memories WHERE id = ${id} AND user_id = ${userId}`;
  if (!rows.length) throw new HttpError(404, "Memory not found");
  return rows[0];
}

export async function getMemoryDetail(userId: string, id: string) {
  const sql = await db();
  const memory = await getMemory(userId, id);
  const links = await sql<(MemoryLink & { other_id: string; other_title: string; other_category_id: string | null; direction: string })[]>`
    SELECT l.id, l.source_id, l.target_id, l.kind, l.strength, l.auto,
           m.id AS other_id, m.title AS other_title, m.category_id AS other_category_id,
           CASE WHEN l.source_id = ${id} THEN 'out' ELSE 'in' END AS direction
    FROM memory_links l
    JOIN memories m ON m.id = CASE WHEN l.source_id = ${id} THEN l.target_id ELSE l.source_id END
    WHERE l.user_id = ${userId} AND (l.source_id = ${id} OR l.target_id = ${id})
    ORDER BY l.strength DESC`;
  const revisions = await sql<{ version: number; changed_by: string; change_note: string | null; created_at: string; snapshot: unknown }[]>`
    SELECT version, changed_by, change_note, created_at, snapshot FROM memory_revisions
    WHERE memory_id = ${id} AND user_id = ${userId} ORDER BY version DESC LIMIT 50`;
  const children = memory.kind === "project"
    ? await sql<{ id: string; title: string; kind: string; task_status: string | null }[]>`
        SELECT id, title, kind, task_status FROM memories WHERE project_id = ${id} AND user_id = ${userId} ORDER BY updated_at DESC LIMIT 100`
    : [];
  let project: { id: string; title: string } | null = null;
  if (memory.project_id) {
    const p = await sql<{ id: string; title: string }[]>`SELECT id, title FROM memories WHERE id = ${memory.project_id}`;
    project = p[0] ?? null;
  }
  return { memory, links, revisions, children, project };
}

/** Fields whose change by a non-owner actor on an important memory requires approval. */
const PROTECTED_IMPORTANCE = 4;

export async function updateMemory(
  userId: string,
  id: string,
  raw: MemoryPatch,
  changedBy: ChangedBy = "user",
): Promise<{ memory: Memory; pendingApproval?: boolean; suggestionId?: string }> {
  const patch = memoryPatch.parse(raw);
  const sql = await db();
  const current = await getMemory(userId, id);
  if (patch.expected_version && patch.expected_version !== current.version) {
    throw new HttpError(409, "This memory was changed elsewhere. Reload and try again.", { current });
  }
  let categoryId = current.category_id;
  if (patch.category_id !== undefined) categoryId = patch.category_id;
  else if (patch.category) categoryId = (await resolveCategoryId(sql, userId, patch.category)) ?? current.category_id;
  if (categoryId && categoryId !== current.category_id) {
    const ok = await sql`SELECT 1 FROM categories WHERE id = ${categoryId} AND user_id = ${userId}`;
    if (!ok.length) throw new HttpError(400, "Unknown category");
  }
  if (patch.project_id !== undefined && patch.project_id === id) throw new HttpError(400, "A memory cannot be its own project");
  if (patch.project_id) await assertOwnedMemory(sql, userId, patch.project_id);

  const next = {
    title: patch.title ?? current.title,
    content: patch.content ?? current.content,
    category_id: categoryId,
    project_id: patch.project_id !== undefined ? patch.project_id : current.project_id,
    kind: patch.kind ?? current.kind,
    status: patch.status ?? current.status,
    importance: patch.importance ?? current.importance,
    tags: patch.tags ? normalizeTags(patch.tags) : current.tags,
    source: current.source,
    task_status: patch.task_status !== undefined ? patch.task_status : current.task_status,
    due_at: patch.due_at !== undefined ? patch.due_at : current.due_at,
  };

  // Never silently overwrite important memories from automated actors: queue for approval.
  if (changedBy !== "user" && current.importance >= PROTECTED_IMPORTANCE && current.status === "confirmed") {
    const [s] = await sql<{ id: string }[]>`
      INSERT INTO suggestions (user_id, type, title, detail, memory_ids, payload)
      VALUES (${userId}, 'update', ${`Proposed update: “${current.title}”`}, ${patch.change_note ?? `Requested via ${changedBy}`},
              ${[id]}, ${sql.json({ memory_id: id, changes: next, base_version: current.version, changed_by: changedBy })})
      RETURNING id`;
    return { memory: current, pendingApproval: true, suggestionId: s.id };
  }

  const [mem] = await sql<Memory[]>`
    UPDATE memories SET title = ${next.title}, content = ${next.content}, category_id = ${next.category_id},
      project_id = ${next.project_id}, kind = ${next.kind}, status = ${next.status}, importance = ${next.importance},
      tags = ${next.tags}, task_status = ${next.task_status}, due_at = ${next.due_at},
      version = version + 1, updated_at = now()
    WHERE id = ${id} AND user_id = ${userId}
    RETURNING ${sql.unsafe(MEMORY_COLUMNS)}`;
  await sql`INSERT INTO memory_revisions (memory_id, user_id, version, snapshot, changed_by, change_note)
            VALUES (${id}, ${userId}, ${mem.version}, ${sql.json(snapshot(mem))}, ${changedBy}, ${patch.change_note ?? null})`;

  const textChanged = next.title !== current.title || next.content !== current.content || next.tags.join() !== current.tags.join();
  if (textChanged || next.project_id !== current.project_id) {
    if (textChanged) await updateEmbedding(sql, mem);
    await autoLink(sql, userId, mem);
  }
  return { memory: mem };
}

export async function restoreRevision(userId: string, id: string, version: number) {
  const sql = await db();
  const rows = await sql<{ snapshot: Record<string, unknown> }[]>`
    SELECT snapshot FROM memory_revisions WHERE memory_id = ${id} AND user_id = ${userId} AND version = ${version}`;
  if (!rows.length) throw new HttpError(404, "Revision not found");
  const s = rows[0].snapshot as Partial<Memory>;
  return updateMemory(userId, id, {
    title: s.title, content: s.content, category_id: s.category_id ?? null, project_id: s.project_id ?? null,
    kind: s.kind, status: s.status, importance: s.importance, tags: s.tags, task_status: s.task_status ?? null,
    due_at: s.due_at ?? null, change_note: `Restored version ${version}`,
  });
}

export async function deleteMemory(userId: string, id: string) {
  const sql = await db();
  const current = await getMemory(userId, id);
  // keep a backup of the deleted memory so it can be recovered
  await sql`INSERT INTO backups (user_id, reason, data)
            VALUES (${userId}, ${"deleted: " + current.title.slice(0, 80)}, ${sql.json({ version: 1, memories: [current] } as never)})`;
  await sql`DELETE FROM memories WHERE id = ${id} AND user_id = ${userId}`;
  return { ok: true };
}

async function updateEmbedding(sql: Sql, mem: Memory) {
  if (!embeddingsEnabled()) return;
  const v = await embed([memoryEmbeddingText(mem)]);
  if (v?.[0]) await sql`UPDATE memories SET embedding = ${v[0]} WHERE id = ${mem.id}`;
}

const STOP = new Set(
  "the and for with that this from have your about what when will into been were they them then than also just like more some very ir kad bet kaip kur kai yra buvo esu mano savo jie jos tai šis sis prie per apie arba taip nuo iki dar labai".split(" "),
);
export function keywords(text: string, max = 12) {
  const counts = new Map<string, number>();
  for (const w of text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || []) {
    if (STOP.has(w)) continue;
    counts.set(w, (counts.get(w) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([w]) => w);
}

/** Connects a memory to related memories using text similarity, shared tags, project and embeddings. */
export async function autoLink(sql: Sql, userId: string, mem: Memory) {
  const scores = new Map<string, number>();
  const add = (id: string, s: number) => scores.set(id, (scores.get(id) || 0) + s);

  const words = keywords(`${mem.title} ${mem.title} ${mem.tags.join(" ")} ${mem.content.slice(0, 2000)}`);
  if (words.length) {
    const q = words.join(" OR ");
    const rows = await sql<{ id: string; rank: number }[]>`
      SELECT id, ts_rank_cd(search, websearch_to_tsquery('simple', ${q})) AS rank
      FROM memories WHERE user_id = ${userId} AND id <> ${mem.id} AND status <> 'archived'
        AND search @@ websearch_to_tsquery('simple', ${q})
      ORDER BY rank DESC LIMIT 12`;
    for (const r of rows) add(r.id, Math.min(0.6, r.rank * 2));
  }
  if (mem.tags.length) {
    const rows = await sql<{ id: string; overlap: number }[]>`
      SELECT id, cardinality(ARRAY(SELECT unnest(tags) INTERSECT SELECT unnest(${mem.tags}::text[]))) AS overlap
      FROM memories WHERE user_id = ${userId} AND id <> ${mem.id} AND tags && ${mem.tags}::text[] LIMIT 50`;
    for (const r of rows) add(r.id, 0.25 * r.overlap);
  }
  const trg = await sql<{ id: string; sim: number }[]>`
    SELECT id, similarity(title, ${mem.title}) AS sim FROM memories
    WHERE user_id = ${userId} AND id <> ${mem.id} AND title % ${mem.title} ORDER BY sim DESC LIMIT 5`;
  for (const r of trg) add(r.id, r.sim * 0.5);

  if (embeddingsEnabled()) {
    const me = await sql<{ embedding: number[] | null }[]>`SELECT embedding FROM memories WHERE id = ${mem.id}`;
    const vec = me[0]?.embedding;
    if (vec) {
      const others = await sql<{ id: string; embedding: number[] }[]>`
        SELECT id, embedding FROM memories WHERE user_id = ${userId} AND id <> ${mem.id} AND embedding IS NOT NULL`;
      for (const o of others) {
        const c = cosine(vec, o.embedding);
        if (c > 0.55) add(o.id, (c - 0.55) * 1.5);
      }
    }
  }

  const top = [...scores.entries()].filter(([, s]) => s >= 0.18).sort((a, b) => b[1] - a[1]).slice(0, 6);
  await sql.begin(async (tx) => {
    await tx`DELETE FROM memory_links WHERE user_id = ${userId} AND auto = true AND kind IN ('related', 'part_of')
             AND (source_id = ${mem.id} OR target_id = ${mem.id})`;
    if (mem.project_id) {
      await tx`INSERT INTO memory_links (user_id, source_id, target_id, kind, strength, auto)
               VALUES (${userId}, ${mem.id}, ${mem.project_id}, 'part_of', 0.9, true)
               ON CONFLICT (source_id, target_id) DO NOTHING`;
    }
    for (const [other, s] of top) {
      if (other === mem.project_id) continue;
      // one link per pair regardless of direction
      const exists = await tx`SELECT 1 FROM memory_links WHERE (source_id = ${other} AND target_id = ${mem.id}) OR (source_id = ${mem.id} AND target_id = ${other})`;
      if (exists.length) continue;
      await tx`INSERT INTO memory_links (user_id, source_id, target_id, kind, strength, auto)
               VALUES (${userId}, ${mem.id}, ${other}, 'related', ${Math.min(1, s)}, true)`;
    }
  });
  await connectToHubs(sql, userId, mem);
}

/**
 * "Nothing floats alone": projects link to the Start hub, instructions/preferences to "Rules for AI",
 * and any memory still without links is attached to its category's strongest memory (or Start).
 */
async function connectToHubs(sql: Sql, userId: string, mem: Memory) {
  if (mem.tags.some((t) => t.startsWith("hub:"))) return;
  const { ensureHub } = await import("./hubs");
  const link = async (target: string, kind: string, strength: number) => {
    if (target === mem.id) return;
    await sql`INSERT INTO memory_links (user_id, source_id, target_id, kind, strength, auto)
              SELECT ${userId}, ${mem.id}, ${target}, ${kind}, ${strength}, true
              WHERE NOT EXISTS (SELECT 1 FROM memory_links WHERE (source_id = ${mem.id} AND target_id = ${target}) OR (source_id = ${target} AND target_id = ${mem.id}))`;
  };
  if (mem.kind === "project") await link(await ensureHub(userId, "start", sql), "part_of", 1);
  if (mem.kind === "instruction") await link(await ensureHub(userId, "rules", sql), "part_of", 1);
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM memory_links WHERE source_id = ${mem.id} OR target_id = ${mem.id}`;
  if (n > 0) return;
  const anchor = mem.category_id
    ? await sql<{ id: string }[]>`SELECT id FROM memories WHERE user_id = ${userId} AND category_id = ${mem.category_id} AND id <> ${mem.id}
        AND status <> 'archived' ORDER BY importance DESC, created_at LIMIT 1`
    : [];
  await link(anchor[0]?.id ?? (await ensureHub(userId, "start", sql)), "related", 0.3);
}

export async function findDuplicates(sql: Sql, userId: string, mem: { id?: string; title: string; content: string }) {
  const rows = await sql<{ id: string; title: string; score: number }[]>`
    SELECT id, title,
      GREATEST(similarity(title, ${mem.title}), similarity(left(content, 500), ${mem.content.slice(0, 500)})) AS score
    FROM memories
    WHERE user_id = ${userId} AND id::text <> ${mem.id ?? ""}
      AND (title % ${mem.title} OR (length(${mem.content}) > 20 AND left(content, 500) % ${mem.content.slice(0, 500)}))
    ORDER BY score DESC LIMIT 5`;
  return rows.filter((r) => r.score >= 0.62);
}

export async function listCategories(userId: string): Promise<Category[]> {
  const sql = await db();
  return sql<Category[]>`
    SELECT c.id, c.name, c.slug, c.color, c.description, c.sort,
           (SELECT count(*)::int FROM memories m WHERE m.category_id = c.id) AS count
    FROM categories c WHERE c.user_id = ${userId} ORDER BY c.sort, c.name`;
}

export async function graphData(userId: string) {
  const sql = await db();
  const nodes = await sql`
    SELECT id, title, category_id, project_id, kind, status, importance, tags, task_status, updated_at, created_at
    FROM memories WHERE user_id = ${userId} ORDER BY importance DESC, updated_at DESC LIMIT 20000`;
  const links = await sql`
    SELECT source_id AS source, target_id AS target, kind, strength FROM memory_links WHERE user_id = ${userId} LIMIT 60000`;
  return { nodes, links };
}

export async function addLink(userId: string, sourceId: string, targetId: string, kind: MemoryLink["kind"] = "related") {
  const sql = await db();
  if (sourceId === targetId) throw new HttpError(400, "Cannot link a memory to itself");
  const owned = await sql`SELECT id FROM memories WHERE user_id = ${userId} AND id IN (${sourceId}, ${targetId})`;
  if (owned.length !== 2) throw new HttpError(404, "Memory not found");
  await sql`DELETE FROM memory_links WHERE user_id = ${userId}
            AND ((source_id = ${targetId} AND target_id = ${sourceId}) OR (source_id = ${sourceId} AND target_id = ${targetId}))`;
  const [l] = await sql`INSERT INTO memory_links (user_id, source_id, target_id, kind, strength, auto)
    VALUES (${userId}, ${sourceId}, ${targetId}, ${kind}, 1, false) RETURNING id`;
  return l;
}

export async function removeLink(userId: string, linkId: string) {
  const sql = await db();
  await sql`DELETE FROM memory_links WHERE id = ${linkId} AND user_id = ${userId}`;
}
