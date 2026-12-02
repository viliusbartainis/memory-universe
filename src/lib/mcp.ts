/**
 * Minimal, stateless MCP server over Streamable HTTP (JSON responses, no SSE).
 * Auth: `Authorization: Bearer <Memory Universe API token>`.
 */
import { z } from "zod";
import { db } from "./db";
import { HttpError } from "./http";
import type { AuthContext } from "./auth";
import { createMemory, findDuplicates, getMemoryDetail, updateMemory, MEMORY_COLUMNS, memoryInput } from "./memories";
import { ensureHub } from "./hubs";
import { SECOND_BRAIN_INSTRUCTIONS } from "./workflow";
import { searchMemories } from "./search";
import { buildContext } from "./exporters";
import { MEMORY_KINDS } from "./types";

const SUPPORTED_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
export const SERVER_INFO = { name: "memory-universe", title: "Memory Universe", version: "0.1.0" };

type JsonRpc = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };

interface Tool {
  name: string;
  description: string;
  scope: "read" | "write";
  inputSchema: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  run: (auth: AuthContext, args: Record<string, unknown>) => Promise<unknown>;
}

const str = (d: string) => ({ type: "string", description: d });

const TOOLS: Tool[] = [
  {
    name: "get_context",
    description: "Get the user's relevant context before starting a task: working preferences, AI instructions, the project file and memories matching the task. Call this first.",
    scope: "read",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: { project: str("Project name or id (optional)"), query: str("What you are about to work on"), max_chars: { type: "integer", minimum: 1000, maximum: 60000 } },
    },
    run: async (a, args) => {
      const p = z.object({ project: z.string().optional(), query: z.string().optional(), max_chars: z.number().int().optional() }).parse(args);
      const r = await buildContext(a.userId, { project: p.project, query: p.query, maxChars: p.max_chars });
      return r.markdown + `\n\n<!-- memory ids used: ${r.memory_ids.join(", ")} -->`;
    },
  },
  {
    name: "search_memories",
    description: "Search stored memories by keywords (and semantically when configured). Returns titles, ids, categories and snippets.",
    scope: "read",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: {
        query: str("Search text"),
        kind: { type: "string", enum: [...MEMORY_KINDS] },
        min_importance: { type: "integer", minimum: 1, maximum: 5 },
        limit: { type: "integer", minimum: 1, maximum: 50 },
      },
    },
    run: async (a, args) => {
      const p = z.object({ query: z.string(), kind: z.string().optional(), min_importance: z.number().int().optional(), limit: z.number().int().optional() }).parse(args);
      const { results } = await searchMemories(a.userId, { q: p.query, kind: p.kind, minImportance: p.min_importance, limit: p.limit ?? 15 });
      if (!results.length) return "No matching memories.";
      return results.map((m) => `- [${m.id}] ${m.title} (${m.kind}, ${m.status}, importance ${m.importance}, updated ${String(m.updated_at).slice(0, 10)})\n  ${m.content.replace(/\s+/g, " ").slice(0, 280)}`).join("\n");
    },
  },
  {
    name: "get_memory",
    description: "Get one memory in full, with its related memories.",
    scope: "read",
    annotations: { readOnlyHint: true },
    inputSchema: { type: "object", required: ["id"], properties: { id: str("Memory id") } },
    run: async (a, args) => {
      const { id } = z.object({ id: z.string().uuid() }).parse(args);
      const d = await getMemoryDetail(a.userId, id);
      return JSON.stringify({
        ...d.memory,
        related: d.links.map((l) => ({ id: l.other_id, title: l.other_title, kind: l.kind })),
        project: d.project,
      }, null, 2);
    },
  },
  {
    name: "list_projects",
    description: "List the user's projects with status.",
    scope: "read",
    annotations: { readOnlyHint: true },
    inputSchema: { type: "object", properties: {} },
    run: async (a) => {
      const sql = await db();
      const rows = await sql<{ id: string; title: string; task_status: string | null; status: string; content: string }[]>`
        SELECT id, title, task_status, status, content FROM memories WHERE user_id = ${a.userId} AND kind = 'project' AND status <> 'archived' ORDER BY importance DESC, updated_at DESC`;
      return rows.length ? rows.map((r) => `- [${r.id}] ${r.title} (${r.task_status ?? "open"}) — ${r.content.replace(/\s+/g, " ").slice(0, 160)}`).join("\n") : "No projects stored.";
    },
  },
  {
    name: "create_memory",
    description: "Store a new durable memory (fact, preference, idea, task...). Only store what the user actually said or confirmed; use status 'assumption' for inferences.",
    scope: "write",
    inputSchema: {
      type: "object",
      required: ["title", "content"],
      properties: {
        title: str("Short specific title"),
        content: str("1-4 sentences"),
        category: str("Category name, e.g. 'Projects', 'Decisions' (optional)"),
        kind: { type: "string", enum: [...MEMORY_KINDS] },
        importance: { type: "integer", minimum: 1, maximum: 5 },
        tags: { type: "array", items: { type: "string" } },
        status: { type: "string", enum: ["confirmed", "assumption"] },
        project: str("Project name or id this belongs to (optional)"),
      },
    },
    run: async (a, args) => {
      const project = typeof args.project === "string" ? await findProjectId(a.userId, args.project) : null;
      const input = memoryInput.parse({ ...args, project_id: project, source: "claude (mcp)" });
      // Update old notes instead of making duplicates
      const sql = await db();
      const near = (await findDuplicates(sql, a.userId, { title: input.title, content: input.content })).filter((d) => d.score >= 0.75);
      if (near.length) {
        return `Not created: this is already stored as [${near[0].id}] “${near[0].title}”. Call get_memory on it and, if something changed, use update_memory instead of creating a duplicate.`;
      }
      const { memory, duplicates } = await createMemory(a.userId, input, "mcp");
      return `Created memory ${memory.id}: ${memory.title}${duplicates.length ? `\nPossible duplicates flagged for review: ${duplicates.map((d) => d.title).join(", ")}` : ""}`;
    },
  },
  {
    name: "save_rule",
    description: "Every time the user corrects you or says they like/dislike something, save it as a rule with their EXACT quote and the reason. Rules are linked to the 'Rules for AI' hub and returned by get_context in every future chat.",
    scope: "write",
    inputSchema: {
      type: "object",
      required: ["rule", "quote"],
      properties: {
        rule: str("The rule as a short instruction, e.g. 'Answer in numbered points 1-10'"),
        quote: str("The user's exact words"),
        reason: str("Why the user wants this (if said)"),
        project: str("Project name if the rule only applies to one project (e.g. a video channel); omit for general rules"),
        importance: { type: "integer", minimum: 1, maximum: 5 },
      },
    },
    run: async (a, args) => {
      const p = z.object({ rule: z.string().min(1).max(300), quote: z.string().min(1).max(4000), reason: z.string().max(2000).optional(), project: z.string().max(200).optional(), importance: z.number().int().min(1).max(5).optional() }).parse(args);
      const projectId = p.project ? await findProjectId(a.userId, p.project) : null;
      const sql = await db();
      const hub = await ensureHub(a.userId, "rules", sql);
      const content = `> "${p.quote}"${p.reason ? `\n\nWhy: ${p.reason}` : ""}`;
      const near = (await findDuplicates(sql, a.userId, { title: p.rule, content })).filter((d) => d.score >= 0.75);
      if (near.length) return `Rule already stored as [${near[0].id}] “${near[0].title}”. Use update_memory if it changed.`;
      const { memory } = await createMemory(a.userId, {
        title: p.rule, content, kind: "instruction", category: "ai-instructions", importance: p.importance ?? 4,
        tags: ["rule"], project_id: projectId, source: "claude (mcp): user correction",
      }, "mcp");
      await sql`INSERT INTO memory_links (user_id, source_id, target_id, kind, strength, auto)
                VALUES (${a.userId}, ${memory.id}, ${hub}, 'part_of', 1, false) ON CONFLICT DO NOTHING`;
      return `Saved rule ${memory.id} and linked it to “Rules for AI”${projectId ? " (applies only to this project)" : ""}.`;
    },
  },
  {
    name: "log_session",
    description: "At the end of each work session: write a short log of what was done and the open points for next time. Appends to today's log note and replaces the 'Next time' note (per project if given), so the next chat can continue right away.",
    scope: "write",
    inputSchema: {
      type: "object",
      required: ["summary", "next_steps"],
      properties: {
        summary: str("What was done in this session (2-6 short points)"),
        next_steps: { type: "array", items: { type: "string" }, description: "Open points to continue next time" },
        project: str("Project name or id (optional)"),
      },
    },
    run: async (a, args) => {
      const p = z.object({ summary: z.string().min(1).max(8000), next_steps: z.array(z.string().max(500)).max(30), project: z.string().optional() }).parse(args);
      const sql = await db();
      const projectId = p.project ? await findProjectId(a.userId, p.project) : null;
      const today = new Date().toISOString().slice(0, 10);
      const logTitle = `Log ${today}`;
      const time = new Date().toISOString().slice(11, 16);
      const entry = `### ${time} UTC${p.project ? ` · ${p.project}` : ""}\n${p.summary}`;
      const [log] = await sql<{ id: string; content: string }[]>`SELECT id, content FROM memories WHERE user_id = ${a.userId} AND title = ${logTitle} AND 'log' = ANY(tags) LIMIT 1`;
      let logId: string;
      if (log) {
        await updateMemory(a.userId, log.id, { content: `${log.content}\n\n${entry}`, change_note: "Session log appended" }, "user");
        logId = log.id;
      } else {
        logId = (await createMemory(a.userId, { title: logTitle, content: entry, kind: "note", category: "tasks", importance: 2, tags: ["log"], source: "claude (mcp): session log" }, "mcp")).memory.id;
      }
      // Next time note: one per project, or the global hub
      const nextTitle = projectId ? `Next time: ${p.project}` : "Next time";
      const nextContent = p.next_steps.length ? p.next_steps.map((s, i) => `${i + 1}. ${s}`).join("\n") : "Nothing open.";
      let nextId: string;
      if (projectId) {
        const [n] = await sql<{ id: string }[]>`SELECT id FROM memories WHERE user_id = ${a.userId} AND project_id = ${projectId} AND 'next-time' = ANY(tags) LIMIT 1`;
        if (n) { await updateMemory(a.userId, n.id, { content: nextContent, change_note: `Updated after session ${today}` }, "user"); nextId = n.id; }
        else nextId = (await createMemory(a.userId, { title: nextTitle, content: nextContent, kind: "task", category: "tasks", importance: 4, tags: ["next-time"], project_id: projectId, source: "claude (mcp): session log" }, "mcp")).memory.id;
      } else {
        nextId = await ensureHub(a.userId, "next", sql);
        await updateMemory(a.userId, nextId, { content: nextContent, change_note: `Updated after session ${today}` }, "user");
      }
      await sql`INSERT INTO memory_links (user_id, source_id, target_id, kind, strength, auto)
                SELECT ${a.userId}, ${logId}, ${nextId}, 'related', 0.6, false
                WHERE NOT EXISTS (SELECT 1 FROM memory_links WHERE (source_id = ${logId} AND target_id = ${nextId}) OR (source_id = ${nextId} AND target_id = ${logId}))`;
      return `Logged session in “${logTitle}” and updated “${nextTitle}” (${p.next_steps.length} open points).`;
    },
  },
  {
    name: "record_decision",
    description: "Record a decision made while working (what was decided and why). Use after completing a task.",
    scope: "write",
    inputSchema: {
      type: "object",
      required: ["title", "decision"],
      properties: { title: str("Short title"), decision: str("What was decided"), rationale: str("Why"), project: str("Project name or id (optional)"), importance: { type: "integer", minimum: 1, maximum: 5 } },
    },
    run: async (a, args) => {
      const p = z.object({ title: z.string().min(1), decision: z.string().min(1), rationale: z.string().optional(), project: z.string().optional(), importance: z.number().int().min(1).max(5).optional() }).parse(args);
      const project = p.project ? await findProjectId(a.userId, p.project) : null;
      const { memory } = await createMemory(a.userId, {
        title: p.title, content: p.decision + (p.rationale ? `\n\nWhy: ${p.rationale}` : ""), kind: "decision",
        category: "decisions", importance: p.importance ?? 3, project_id: project, source: "claude (mcp)",
      }, "mcp");
      return `Recorded decision ${memory.id}${project ? " (linked to project)" : ""}.`;
    },
  },
  {
    name: "update_memory",
    description: "Update an existing memory. Changes to important (4-5) confirmed memories are queued for the user's approval instead of applied. Revision history is kept.",
    scope: "write",
    inputSchema: {
      type: "object",
      required: ["id", "change_note"],
      properties: {
        id: str("Memory id"), title: str("New title"), content: str("New full content"),
        status: { type: "string", enum: ["confirmed", "assumption", "outdated", "archived"] },
        task_status: { type: "string", enum: ["open", "in_progress", "done"] },
        tags: { type: "array", items: { type: "string" } },
        change_note: str("Why this change"),
      },
    },
    run: async (a, args) => {
      const { id, ...rest } = z.object({ id: z.string().uuid() }).passthrough().parse(args);
      const r = await updateMemory(a.userId, id, rest as never, "mcp");
      return r.pendingApproval ? `This memory is important, so the change was queued for the user's approval (suggestion ${r.suggestionId}).` : `Updated ${r.memory.id} to version ${r.memory.version}.`;
    },
  },
];

async function findProjectId(userId: string, ref: string) {
  const sql = await db();
  const rows = await sql<{ id: string }[]>`
    SELECT id FROM memories WHERE user_id = ${userId} AND kind = 'project'
      AND (id::text = ${ref} OR lower(title) = ${ref.toLowerCase()} OR title ILIKE ${"%" + ref + "%"}) LIMIT 1`;
  return rows[0]?.id ?? null;
}

function rpcResult(id: JsonRpc["id"], result: unknown) {
  return { jsonrpc: "2.0", id: id ?? null, result };
}
function rpcError(id: JsonRpc["id"], code: number, message: string) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

export async function handleRpc(auth: AuthContext, msg: JsonRpc): Promise<object | null> {
  const isNotification = msg.id === undefined;
  try {
    switch (msg.method) {
      case "initialize": {
        const requested = String(msg.params?.protocolVersion || "");
        return rpcResult(msg.id, {
          protocolVersion: SUPPORTED_VERSIONS.includes(requested) ? requested : SUPPORTED_VERSIONS[1],
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions: SECOND_BRAIN_INSTRUCTIONS,
        });
      }
      case "ping":
        return rpcResult(msg.id, {});
      case "tools/list":
        return rpcResult(msg.id, {
          tools: TOOLS.filter((t) => auth.scopes.includes(t.scope)).map((t) => ({
            name: t.name, description: t.description, inputSchema: t.inputSchema, ...(t.annotations ? { annotations: t.annotations } : {}),
          })),
        });
      case "tools/call": {
        const name = String(msg.params?.name || "");
        const tool = TOOLS.find((t) => t.name === name);
        if (!tool) return rpcError(msg.id, -32602, `Unknown tool: ${name}`);
        if (!auth.scopes.includes(tool.scope)) return rpcResult(msg.id, { isError: true, content: [{ type: "text", text: `Token lacks '${tool.scope}' scope.` }] });
        try {
          const out = await tool.run(auth, (msg.params?.arguments as Record<string, unknown>) || {});
          return rpcResult(msg.id, { content: [{ type: "text", text: typeof out === "string" ? out : JSON.stringify(out, null, 2) }] });
        } catch (e) {
          const text = e instanceof z.ZodError ? `Invalid arguments: ${e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`
            : e instanceof HttpError ? e.message : "Tool failed";
          if (!(e instanceof z.ZodError) && !(e instanceof HttpError)) console.error(e);
          return rpcResult(msg.id, { isError: true, content: [{ type: "text", text }] });
        }
      }
      default:
        if (msg.method?.startsWith("notifications/")) return null;
        return isNotification ? null : rpcError(msg.id, -32601, `Method not found: ${msg.method}`);
    }
  } catch (e) {
    console.error(e);
    return isNotification ? null : rpcError(msg.id, -32603, "Internal error");
  }
}

export { MEMORY_COLUMNS };
