import { db } from "./db";
import { resolveCategoryId } from "./memories";

type Sql = Awaited<ReturnType<typeof db>>;

/** Special hub memories the second-brain workflow relies on. Identified by a `hub:<key>` tag. */
export const HUBS = {
  start: {
    title: "Start",
    content: "Entry point of the memory universe. Every project hub links here.",
    category: "projects",
    kind: "note",
  },
  rules: {
    title: "Rules for AI",
    content: "Rules the user gave when correcting the AI or saying what they like. Each rule is linked here. Read and follow them at the start of every chat.",
    category: "ai-instructions",
    kind: "instruction",
  },
  next: {
    title: "Next time",
    content: "Open points to continue in the next session.",
    category: "tasks",
    kind: "note",
  },
} as const;
export type HubKey = keyof typeof HUBS;

/** Returns the hub memory id, creating it (without auto-linking) when missing. */
export async function ensureHub(userId: string, key: HubKey, sql?: Sql): Promise<string> {
  sql = sql ?? (await db());
  const tag = `hub:${key}`;
  const found = await sql<{ id: string }[]>`SELECT id FROM memories WHERE user_id = ${userId} AND ${tag} = ANY(tags) ORDER BY created_at LIMIT 1`;
  if (found.length) return found[0].id;
  const h = HUBS[key];
  const categoryId = await resolveCategoryId(sql, userId, h.category);
  const [m] = await sql<{ id: string }[]>`
    INSERT INTO memories (user_id, title, content, category_id, kind, status, importance, tags, source)
    VALUES (${userId}, ${h.title}, ${h.content}, ${categoryId}, ${h.kind}, 'confirmed', 5, ${["hub", tag]}, 'system')
    RETURNING id`;
  await sql`INSERT INTO memory_revisions (memory_id, user_id, version, snapshot, changed_by, change_note)
            VALUES (${m.id}, ${userId}, 1, ${sql.json({ title: h.title, content: h.content, kind: h.kind, tags: ["hub", tag] })}, 'user', 'Hub created')`;
  if (key !== "start") {
    const start = await ensureHub(userId, "start", sql);
    await sql`INSERT INTO memory_links (user_id, source_id, target_id, kind, strength, auto)
              VALUES (${userId}, ${m.id}, ${start}, 'part_of', 1, false) ON CONFLICT DO NOTHING`;
  }
  return m.id;
}

export function hubKeyOf(tags: string[]): HubKey | null {
  const t = tags.find((x) => x.startsWith("hub:"));
  return t ? (t.slice(4) as HubKey) : null;
}
