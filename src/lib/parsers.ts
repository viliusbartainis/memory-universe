/**
 * Pure parsing helpers for imports. Safe to use in the browser (parse large exports locally
 * so only selected conversations are uploaded) and on the server.
 */
export interface ParsedConversation {
  title: string;
  created_at?: string;
  messages: { role: "user" | "assistant" | "system"; text: string }[];
}

export interface ParsedMarkdownMemory {
  title: string;
  content: string;
  category?: string;
  tags: string[];
  importance?: number;
  kind?: string;
  status?: string;
}

type AnyObj = Record<string, unknown>;
const isObj = (v: unknown): v is AnyObj => typeof v === "object" && v !== null;

function chatgptConversation(c: AnyObj): ParsedConversation | null {
  const mapping = c.mapping as Record<string, AnyObj> | undefined;
  if (!mapping) return null;
  const nodes = Object.values(mapping)
    .map((n) => n.message as AnyObj | undefined)
    .filter((m): m is AnyObj => !!m && isObj(m.content));
  nodes.sort((a, b) => Number(a.create_time || 0) - Number(b.create_time || 0));
  const messages: ParsedConversation["messages"] = [];
  for (const m of nodes) {
    const role = (m.author as AnyObj)?.role as string;
    if (role !== "user" && role !== "assistant") continue;
    const parts = ((m.content as AnyObj).parts as unknown[]) || [];
    const text = parts.filter((p) => typeof p === "string").join("\n").trim();
    if (text) messages.push({ role, text });
  }
  return {
    title: String(c.title || "Untitled conversation"),
    created_at: c.create_time ? new Date(Number(c.create_time) * 1000).toISOString() : undefined,
    messages,
  };
}

function claudeConversation(c: AnyObj): ParsedConversation | null {
  const msgs = c.chat_messages as AnyObj[] | undefined;
  if (!Array.isArray(msgs)) return null;
  const messages: ParsedConversation["messages"] = [];
  for (const m of msgs) {
    const role = m.sender === "human" ? "user" : m.sender === "assistant" ? "assistant" : null;
    if (!role) continue;
    let text = typeof m.text === "string" ? m.text : "";
    if (!text && Array.isArray(m.content)) {
      text = (m.content as AnyObj[]).map((b) => (typeof b.text === "string" ? b.text : "")).join("\n");
    }
    if (text.trim()) messages.push({ role, text: text.trim() });
  }
  return { title: String(c.name || "Untitled conversation"), created_at: c.created_at as string | undefined, messages };
}

/** Detects and parses ChatGPT (conversations.json), Claude (conversations.json) or generic message arrays. */
export function parseConversationExport(jsonText: string): ParsedConversation[] {
  const data = JSON.parse(jsonText) as unknown;
  const arr = Array.isArray(data) ? data : isObj(data) && Array.isArray(data.conversations) ? data.conversations : [data];
  const out: ParsedConversation[] = [];
  for (const c of arr as unknown[]) {
    if (!isObj(c)) continue;
    const conv =
      chatgptConversation(c) ??
      claudeConversation(c) ??
      (Array.isArray(c.messages)
        ? {
            title: String(c.title || c.name || "Conversation"),
            messages: (c.messages as AnyObj[])
              .map((m) => ({
                role: (m.role === "assistant" ? "assistant" : m.role === "system" ? "system" : "user") as "user" | "assistant" | "system",
                text: String(m.content ?? m.text ?? ""),
              }))
              .filter((m) => m.text.trim()),
          }
        : null);
    if (conv && conv.messages.length) out.push(conv);
  }
  return out;
}

/** Parses pasted transcripts like "User: ...\nAssistant: ..." (falls back to one user message). */
export function parsePlainTranscript(text: string, title = "Pasted conversation"): ParsedConversation {
  const re = /^(user|human|me|you|aš|as|assistant|claude|chatgpt|ai|gpt)\s*:\s*/gim;
  const messages: ParsedConversation["messages"] = [];
  const idx: { role: "user" | "assistant"; start: number; textStart: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const who = m[1].toLowerCase();
    idx.push({ role: ["assistant", "claude", "chatgpt", "ai", "gpt"].includes(who) ? "assistant" : "user", start: m.index, textStart: m.index + m[0].length });
  }
  if (idx.length < 2) return { title, messages: [{ role: "user", text: text.trim() }] };
  for (let i = 0; i < idx.length; i++) {
    const t = text.slice(idx[i].textStart, i + 1 < idx.length ? idx[i + 1].start : undefined).trim();
    if (t) messages.push({ role: idx[i].role, text: t });
  }
  return { title, messages };
}

export function conversationToText(c: ParsedConversation) {
  return c.messages.map((m) => `${m.role === "user" ? "USER" : m.role === "assistant" ? "ASSISTANT" : "SYSTEM"}: ${m.text}`).join("\n\n");
}

/**
 * Markdown → memories. `# Heading` = category hint, `## Heading` = memory.
 * Optional meta line directly under a memory heading: `kind: x | status: y | importance: 4 | tags: a, b`.
 * Files without `##` headings: each `#` section (or the whole file) becomes one memory.
 */
export function parseMarkdownMemories(md: string, fallbackTitle = "Imported note"): ParsedMarkdownMemory[] {
  const lines = md.replace(/\r\n/g, "\n").replace(/<!--[\s\S]*?-->/g, "").split("\n");
  const hasH2 = lines.some((l) => /^##\s+/.test(l));
  const out: ParsedMarkdownMemory[] = [];
  let category: string | undefined;
  let cur: ParsedMarkdownMemory | null = null;
  let metaAllowed = false;
  const flush = () => {
    if (cur) {
      cur.content = cur.content.trim();
      if (cur.title.trim() && (cur.content || cur.title !== fallbackTitle)) out.push(cur);
    }
    cur = null;
  };
  for (const line of lines) {
    const h1 = line.match(/^#\s+(.+)/);
    const h2 = line.match(/^##\s+(.+)/);
    if (hasH2 && h1) { flush(); category = h1[1].trim(); continue; }
    if ((hasH2 && h2) || (!hasH2 && h1)) {
      flush();
      cur = { title: (h2 || h1)![1].trim().slice(0, 300), content: "", category: hasH2 ? category : undefined, tags: [] };
      metaAllowed = true;
      continue;
    }
    if (cur && metaAllowed && /^\s*(kind|status|importance|tags)\s*:/i.test(line)) {
      for (const part of line.split("|")) {
        const [k, ...v] = part.split(":");
        const key = k.trim().toLowerCase();
        const val = v.join(":").trim();
        if (key === "tags") cur.tags = val.split(",").map((t) => t.trim()).filter(Boolean);
        else if (key === "importance") cur.importance = Math.min(5, Math.max(1, parseInt(val) || 3));
        else if (key === "kind") cur.kind = val;
        else if (key === "status") cur.status = val;
      }
      metaAllowed = false;
      continue;
    }
    if (line.trim()) metaAllowed = false;
    if (!cur && !line.trim()) continue;
    if (!cur) cur = { title: fallbackTitle, content: "", category, tags: [] };
    cur.content += line + "\n";
    for (const t of line.match(/(^|\s)#([\p{L}\p{N}_-]{2,40})/gu) || []) cur.tags.push(t.trim().slice(1));
  }
  flush();
  for (const m of out) m.tags = [...new Set(m.tags.map((t) => t.toLowerCase()))];
  return out;
}
