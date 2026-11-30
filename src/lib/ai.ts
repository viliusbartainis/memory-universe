import Anthropic from "@anthropic-ai/sdk";
import { HttpError } from "./http";

/** All AI calls run server-side. The API key is never sent to the browser. */
export function aiEnabled() {
  return !!process.env.ANTHROPIC_API_KEY;
}

export function aiModel() {
  return process.env.ANTHROPIC_MODEL || "claude-opus-5-5";
}

let client: Anthropic | null = null;
function getClient() {
  if (!aiEnabled()) throw new HttpError(503, "AI is not configured. Set ANTHROPIC_API_KEY on the server.");
  if (!client) client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 280_000 });
  return client;
}

const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2", "claude-opus-5"]);

/** One structured-output call. Returns parsed JSON matching `schema`. */
export async function callJSON<T>(opts: {
  system: string;
  user: string;
  schema: Record<string, unknown>;
  maxTokens?: number;
  effort?: "low" | "medium" | "high";
}): Promise<T> {
  const c = getClient();
  const model = aiModel();
  const useFallback = FALLBACK_MODELS.has(model);
  try {
    const stream = c.beta.messages.stream({
      model,
      max_tokens: opts.maxTokens ?? 16000,
      system: opts.system,
      messages: [{ role: "user", content: opts.user }],
      output_config: { effort: opts.effort ?? "medium", format: { type: "json_schema", schema: opts.schema } },
      ...(useFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    });
    const res = await stream.finalMessage();
    if (res.stop_reason === "refusal") throw new HttpError(422, "The AI declined this request.");
    if (res.stop_reason === "max_tokens") throw new HttpError(502, "AI response was too long and got cut off. Try a smaller input.");
    const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new HttpError(502, "AI returned invalid JSON");
    }
  } catch (e) {
    if (e instanceof HttpError) throw e;
    if (e instanceof Anthropic.AuthenticationError) throw new HttpError(503, "AI key is invalid (check ANTHROPIC_API_KEY).");
    if (e instanceof Anthropic.RateLimitError) throw new HttpError(429, "AI rate limit reached. Try again shortly.");
    if (e instanceof Anthropic.BadRequestError) throw new HttpError(502, `AI request rejected: ${e.message}`);
    if (e instanceof Anthropic.APIError) throw new HttpError(502, `AI service error (${e.status ?? "network"}).`);
    throw e;
  }
}

const NO_INVENTION = `Hard rules:
- Never invent personal information. Use only what is explicitly present in the provided text or memories.
- Distinguish confirmed facts (the user stated it directly) from assumptions (inferred, implied, or stated by the assistant rather than the user).
- Prefer durable knowledge (identity, preferences, goals, decisions, projects, skills, rules) over transient chatter.`;

// ---------- Extraction from conversations ----------

export interface ExtractedMemory {
  title: string;
  content: string;
  category: string;
  kind: string;
  importance: number;
  tags: string[];
  status: "confirmed" | "assumption";
  evidence: string;
  relation: "new" | "update" | "duplicate" | "contradiction";
  existing_id: string | null;
}

export async function extractMemories(input: {
  text: string;
  title: string;
  categories: string[];
  existing: { id: string; title: string; content: string }[];
}) {
  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["summary", "memories"],
    properties: {
      summary: { type: "string", description: "3-8 short bullet points summarising the conversation" },
      memories: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["title", "content", "category", "kind", "importance", "tags", "status", "evidence", "relation", "existing_id"],
          properties: {
            title: { type: "string" },
            content: { type: "string" },
            category: { type: "string", enum: input.categories },
            kind: { type: "string", enum: ["note", "fact", "preference", "instruction", "decision", "goal", "task", "idea", "project", "achievement", "skill", "habit"] },
            importance: { type: "integer", enum: [1, 2, 3, 4, 5] },
            tags: { type: "array", items: { type: "string" } },
            status: { type: "string", enum: ["confirmed", "assumption"] },
            evidence: { type: "string", description: "Short verbatim quote from the conversation supporting this memory" },
            relation: { type: "string", enum: ["new", "update", "duplicate", "contradiction"] },
            existing_id: { type: ["string", "null"], description: "id of the existing memory this updates/duplicates/contradicts, else null" },
          },
        },
      },
    },
  };
  const existing = input.existing
    .map((m) => `- [${m.id}] ${m.title}: ${m.content.replace(/\s+/g, " ").slice(0, 160)}`)
    .join("\n");
  return callJSON<{ summary: string; memories: ExtractedMemory[] }>({
    system: `You extract long-term memories about the user from AI conversation transcripts for a personal knowledge base.
${NO_INVENTION}
- Each memory: a short specific title, and content of 1-4 sentences written in the user's language (the language the user writes in).
- importance: 5 = core identity/rule, 4 = important goal/decision/preference, 3 = useful, 1-2 = minor.
- Compare with EXISTING MEMORIES. If a fact is already stored, use relation "duplicate"; if it refines/changes one, "update" (content = full new version); if it conflicts, "contradiction". Otherwise "new" with existing_id null.
- Return at most 40 memories. Return an empty list if nothing durable is present.`,
    user: `CATEGORIES: ${input.categories.join(", ")}

EXISTING MEMORIES:
${existing || "(none)"}

CONVERSATION “${input.title}”:
"""
${input.text}
"""`,
    schema,
    maxTokens: 24000,
  });
}

// ---------- Chat over memories ----------

export async function answerFromMemories(input: {
  question: string;
  memories: { id: string; title: string; content: string; category: string | null; kind: string; status: string; importance: number; updated_at: string; task_status: string | null }[];
  history: { role: "user" | "assistant"; content: string }[];
  today: string;
}) {
  const ctx = input.memories
    .map((m) => `<memory id="${m.id}" category="${m.category ?? ""}" kind="${m.kind}" status="${m.status}" importance="${m.importance}" updated="${m.updated_at.slice(0, 10)}"${m.task_status ? ` task_status="${m.task_status}"` : ""}>\n${m.title}\n${m.content}\n</memory>`)
    .join("\n");
  const hist = input.history.slice(-8).map((h) => `${h.role.toUpperCase()}: ${h.content.slice(0, 1500)}`).join("\n");
  return callJSON<{ answer: string; used_memory_ids: string[]; missing_info: string | null }>({
    system: `You are the user's personal memory assistant. Answer ONLY from the stored memories provided. Today is ${input.today}.
${NO_INVENTION}
- Answer in the language of the question.
- Format: short numbered points (max 10), direct and actionable, no filler.
- Mark anything from status="assumption" memories as unconfirmed; mention when a memory is status="outdated" or old.
- If the memories do not contain the answer, say so plainly and put what is missing in missing_info.
- used_memory_ids: ids of the memories you actually relied on.`,
    user: `STORED MEMORIES:\n${ctx || "(no relevant memories found)"}\n\nRECENT CHAT:\n${hist || "(none)"}\n\nQUESTION: ${input.question}`,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["answer", "used_memory_ids", "missing_info"],
      properties: {
        answer: { type: "string" },
        used_memory_ids: { type: "array", items: { type: "string" } },
        missing_info: { type: ["string", "null"] },
      },
    },
    maxTokens: 8000,
    effort: "low",
  });
}

// ---------- Consistency review ----------

export async function reviewConsistency(input: {
  memories: { id: string; title: string; content: string; status: string; updated_at: string; category: string | null }[];
  today: string;
}) {
  const list = input.memories
    .map((m) => `[${m.id}] (${m.category ?? "-"}, ${m.status}, updated ${m.updated_at.slice(0, 10)}) ${m.title}: ${m.content.replace(/\s+/g, " ").slice(0, 300)}`)
    .join("\n");
  return callJSON<{ issues: { type: "contradiction" | "outdated" | "duplicate"; memory_ids: string[]; explanation: string; suggested_fix: string }[] }>({
    system: `You audit a personal knowledge base. Today is ${input.today}. Find:
- contradiction: two or more memories that cannot both be true,
- outdated: memories that are likely no longer true (passed deadlines, superseded by newer memories, time-bound statements),
- duplicate: memories that state the same thing.
${NO_INVENTION}
Only report clear issues. Use exact ids. Keep explanations to one sentence; suggested_fix is a concrete action. Write in the language the memories use.`,
    user: list,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["issues"],
      properties: {
        issues: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["type", "memory_ids", "explanation", "suggested_fix"],
            properties: {
              type: { type: "string", enum: ["contradiction", "outdated", "duplicate"] },
              memory_ids: { type: "array", items: { type: "string" } },
              explanation: { type: "string" },
              suggested_fix: { type: "string" },
            },
          },
        },
      },
    },
    maxTokens: 16000,
  });
}

// ---------- Auto-categorisation ----------

export async function classifyMemory(input: { title: string; content: string; categories: string[] }) {
  return callJSON<{ category: string; kind: string; tags: string[] }>({
    system: "Classify a personal knowledge-base memory. Pick the single best category, a kind, and 1-5 short lowercase tags taken from the text. Do not add information.",
    user: `CATEGORIES: ${input.categories.join(", ")}\n\nTITLE: ${input.title}\nCONTENT: ${input.content.slice(0, 4000)}`,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["category", "kind", "tags"],
      properties: {
        category: { type: "string", enum: input.categories },
        kind: { type: "string", enum: ["note", "fact", "preference", "instruction", "decision", "goal", "task", "idea", "project", "achievement", "skill", "habit"] },
        tags: { type: "array", items: { type: "string" } },
      },
    },
    maxTokens: 2000,
    effort: "low",
  });
}
