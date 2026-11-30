/**
 * Minimal, stateless MCP server over Streamable HTTP (JSON responses, no SSE).
 * Auth: `Authorization: Bearer <Memory Universe API token>`.
 */
import { z } from "zod";
import { db } from "./db";
import { HttpError } from "./http";
import type { AuthContext } from "./auth";
import { createMemory, getMemoryDetail, updateMemory, MEMORY_COLUMNS, memoryInput } from "./memories";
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
      const { memory, duplicates } = await createMemory(a.userId, input, "mcp");
      return `Created memory ${memory.id}: ${memory.title}${duplicates.length ? `\nPossible duplicates flagged for review: ${duplicates.map((d) => d.title).join(", ")}` : ""}`;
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
          instructions: "Personal memory of the user. Call get_context before substantial work; record_decision / create_memory after. Never invent personal information.",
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
