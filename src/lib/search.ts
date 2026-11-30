import { z } from "zod";
import { db } from "./db";
import { MEMORY_COLUMNS } from "./memories";
import { embed, embeddingsEnabled, cosine } from "./embeddings";
import { MEMORY_KINDS, MEMORY_STATUSES, type Memory } from "./types";

export const searchParams = z.object({
  q: z.string().max(500).optional().default(""),
  category: z.string().optional(),          // comma separated category ids
  tags: z.string().optional(),              // comma separated
  kind: z.string().optional(),              // comma separated
  status: z.string().optional(),            // comma separated
  project: z.string().uuid().optional(),
  minImportance: z.coerce.number().int().min(1).max(5).optional(),
  from: z.string().optional(),              // ISO date
  to: z.string().optional(),
  semantic: z.enum(["auto", "on", "off"]).optional().default("auto"),
  sort: z.enum(["relevance", "updated", "created", "importance"]).optional().default("relevance"),
  limit: z.coerce.number().int().min(1).max(500).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0),
});
export type SearchParams = z.input<typeof searchParams>;

const list = (s?: string) => (s ? s.split(",").map((x) => x.trim()).filter(Boolean) : []);

/** Converts free text to a prefix tsquery: "vint hub" -> "vint:* & hub:*" (safe: only letters/digits). */
function prefixQuery(q: string) {
  const words = q.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  return words.slice(0, 8).map((w) => `${w}:*`).join(" & ");
}

export type SearchResult = Memory & { score: number; snippet?: string; match: ("keyword" | "fuzzy" | "semantic")[] };

export async function searchMemories(userId: string, raw: SearchParams): Promise<{ results: SearchResult[]; total: number; semantic: boolean }> {
  const p = searchParams.parse(raw);
  const sql = await db();
  const cats = list(p.category).filter((c) => /^[0-9a-f-]{36}$/i.test(c));
  const tags = list(p.tags).map((t) => t.toLowerCase());
  const kinds = list(p.kind).filter((k) => (MEMORY_KINDS as readonly string[]).includes(k));
  const statuses = list(p.status).filter((k) => (MEMORY_STATUSES as readonly string[]).includes(k));
  const from = p.from && !isNaN(Date.parse(p.from)) ? new Date(p.from) : null;
  const to = p.to && !isNaN(Date.parse(p.to)) ? new Date(p.to) : null;

  const filters = sql`
    m.user_id = ${userId}
    ${cats.length ? sql`AND m.category_id = ANY(${cats}::uuid[])` : sql``}
    ${tags.length ? sql`AND m.tags && ${tags}::text[]` : sql``}
    ${kinds.length ? sql`AND m.kind = ANY(${kinds}::text[])` : sql``}
    ${statuses.length ? sql`AND m.status = ANY(${statuses}::text[])` : sql``}
    ${p.project ? sql`AND (m.project_id = ${p.project} OR m.id = ${p.project})` : sql``}
    ${p.minImportance ? sql`AND m.importance >= ${p.minImportance}` : sql``}
    ${from ? sql`AND m.updated_at >= ${from}` : sql``}
    ${to ? sql`AND m.updated_at <= ${to}` : sql``}
  `;

  const q = p.q.trim();
  const order =
    p.sort === "created" ? sql`m.created_at DESC`
    : p.sort === "importance" ? sql`m.importance DESC, m.updated_at DESC`
    : p.sort === "updated" ? sql`m.updated_at DESC`
    : q ? sql`score DESC, m.importance DESC` : sql`m.importance DESC, m.updated_at DESC`;

  if (!q) {
    const rows = await sql<SearchResult[]>`
      SELECT ${sql.unsafe(MEMORY_COLUMNS.split(", ").map((c) => "m." + c).join(", "))}, 0::real AS score, count(*) OVER()::int AS total
      FROM memories m WHERE ${filters} ORDER BY ${order} LIMIT ${p.limit} OFFSET ${p.offset}`;
    const total = (rows[0] as unknown as { total?: number })?.total ?? 0;
    return { results: rows.map((r) => ({ ...r, match: [] })), total, semantic: false };
  }

  const tsq = prefixQuery(q);
  const like = `%${q.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
  const rows = await sql<(SearchResult & { kw: boolean; fz: boolean; total: number })[]>`
    SELECT ${sql.unsafe(MEMORY_COLUMNS.split(", ").map((c) => "m." + c).join(", "))},
      (CASE WHEN ${tsq} <> '' AND m.search @@ to_tsquery('simple', ${tsq}) THEN ts_rank_cd(m.search, to_tsquery('simple', ${tsq})) ELSE 0 END
        + similarity(m.title, ${q}) * 0.8
        + CASE WHEN m.title ILIKE ${like} THEN 0.5 ELSE 0 END
        + CASE WHEN m.content ILIKE ${like} THEN 0.15 ELSE 0 END
        + m.importance * 0.01)::real AS score,
      (${tsq} <> '' AND m.search @@ to_tsquery('simple', ${tsq})) AS kw,
      (similarity(m.title, ${q}) > 0.25) AS fz,
      ts_headline('simple', m.content, CASE WHEN ${tsq} <> '' THEN to_tsquery('simple', ${tsq}) ELSE plainto_tsquery('simple', '') END,
        'MaxWords=22, MinWords=8, StartSel=«, StopSel=», MaxFragments=1') AS snippet,
      count(*) OVER()::int AS total
    FROM memories m
    WHERE ${filters} AND (
      (${tsq} <> '' AND m.search @@ to_tsquery('simple', ${tsq}))
      OR m.title % ${q} OR m.title ILIKE ${like} OR m.content ILIKE ${like}
    )
    ORDER BY ${order}
    LIMIT ${Math.max(p.limit, 100)} OFFSET ${p.offset}`;

  let results: SearchResult[] = rows.map((r) => {
    const match: SearchResult["match"] = [];
    if (r.kw) match.push("keyword");
    if (r.fz) match.push("fuzzy");
    const { kw: _k, fz: _f, total: _t, ...rest } = r;
    return { ...rest, match };
  });
  let total = rows[0]?.total ?? 0;

  const useSemantic = p.semantic !== "off" && embeddingsEnabled() && p.offset === 0;
  if (useSemantic) {
    const qv = await embed([q], "query");
    if (qv?.[0]) {
      const cands = await sql<(Memory & { embedding: number[] })[]>`
        SELECT ${sql.unsafe(MEMORY_COLUMNS.split(", ").map((c) => "m." + c).join(", "))}, m.embedding
        FROM memories m WHERE ${filters} AND m.embedding IS NOT NULL`;
      const byId = new Map(results.map((r) => [r.id, r]));
      for (const c of cands) {
        const sim = cosine(qv[0], c.embedding);
        if (sim < 0.35) continue;
        const { embedding: _e, ...mem } = c;
        const existing = byId.get(c.id);
        if (existing) {
          existing.score += sim;
          existing.match.push("semantic");
        } else {
          const r: SearchResult = { ...mem, score: sim * 0.9, match: ["semantic"] };
          byId.set(c.id, r);
          results.push(r);
          total++;
        }
      }
      if (p.sort === "relevance") results.sort((a, b) => b.score - a.score);
    }
  }
  results = results.slice(0, p.limit);
  return { results, total, semantic: useSemantic };
}
