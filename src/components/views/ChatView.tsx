"use client";

import { useEffect, useRef, useState } from "react";
import { Send, Trash2, Sparkles, AlertTriangle } from "lucide-react";
import { api } from "../api";
import { useStore } from "../store";
import { CategoryDot, Spinner, ViewHeader } from "../ui";
import { Markdown } from "../Markdown";

interface Msg { id: string; role: "user" | "assistant"; content: string; memory_ids: string[]; created_at: string }
interface Used { id: string; title: string; category_id: string | null; status: string }

const EXAMPLES = [
  "What are my current goals?", "What should I work on next?", "What decisions have I made about Vinted Hub?",
  "What are my preferred working methods?", "What projects are currently active?", "What information is outdated?", "What do you know about me?",
];

export default function ChatView() {
  const s = useStore();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [used, setUsed] = useState<Record<string, Used[]>>({});
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<{ messages: Msg[] }>("/api/ai/chat").then((r) => setMsgs(r.messages)).catch(() => {}).finally(() => setLoaded(true));
  }, []);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs.length, busy]);

  const titleOf = (id: string) => s.graph.nodes.find((n) => n.id === id);

  const send = async (q?: string) => {
    const message = (q ?? text).trim();
    if (!message || busy) return;
    setText("");
    const temp: Msg = { id: "tmp" + Date.now(), role: "user", content: message, memory_ids: [], created_at: new Date().toISOString() };
    setMsgs((m) => [...m, temp]);
    setBusy(true);
    try {
      const r = await api<{ message: Msg; used: Used[] }>("/api/ai/chat", { body: { message } });
      setMsgs((m) => [...m, r.message]);
      setUsed((u) => ({ ...u, [r.message.id]: r.used }));
      if (r.used.length) s.setHighlightIds(new Set(r.used.map((x) => x.id)));
    } catch (e) {
      s.toast((e as Error).message, "error");
      setMsgs((m) => m.filter((x) => x.id !== temp.id));
      setText(message);
    } finally { setBusy(false); }
  };

  const clear = async () => {
    if (!confirm("Clear chat history? Memories are not affected.")) return;
    await api("/api/ai/chat", { method: "DELETE" });
    setMsgs([]);
  };

  return (
    <div className="flex flex-col min-h-[calc(100dvh-8rem)]">
      <ViewHeader title="AI Chat" subtitle={s.me.features.ai ? `Answers only from your stored memories · ${s.me.features.aiModel}` : "AI is not configured on the server"}
        actions={msgs.length > 0 && <button className="btn" onClick={clear}><Trash2 size={14} /> Clear</button>} />
      {!s.me.features.ai && (
        <div className="glass rounded-xl p-4 mb-4 flex gap-3 text-[13px]">
          <AlertTriangle size={18} className="text-amber-300 shrink-0" />
          <div>Set <code>ANTHROPIC_API_KEY</code> in the server environment (e.g. Vercel → Settings → Environment Variables) and redeploy to enable chat, import extraction and consistency checks. Search, graph and Claude integration work without it.</div>
        </div>
      )}
      <div className="flex-1 space-y-4">
        {loaded && msgs.length === 0 && (
          <div className="text-center py-10">
            <Sparkles className="mx-auto text-violet-300 mb-3" />
            <div className="text-dim text-[13px] mb-4">Ask about your stored knowledge</div>
            <div className="flex flex-wrap gap-2 justify-center max-w-2xl mx-auto">
              {EXAMPLES.map((e) => <button key={e} className="chip hover:text-ink hover:border-violet-400/40 !py-1.5 !px-3" disabled={!s.me.features.ai} onClick={() => send(e)}>{e}</button>)}
            </div>
          </div>
        )}
        {msgs.map((m) => (
          <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"} fade-up`}>
            <div className={`max-w-[92%] sm:max-w-[80%] rounded-2xl px-4 py-3 ${m.role === "user" ? "bg-violet-500/20 border border-violet-400/20" : "glass"}`}>
              {m.role === "assistant" ? <Markdown text={m.content} className="text-[13.5px]" /> : <div className="whitespace-pre-wrap text-[13.5px]">{m.content}</div>}
              {m.role === "assistant" && m.memory_ids.length > 0 && (
                <div className="mt-3 pt-2 border-t border-white/5">
                  <div className="text-[11px] text-faint mb-1.5">Memories used ({m.memory_ids.length})</div>
                  <div className="flex flex-wrap gap-1.5">
                    {(used[m.id] || m.memory_ids.map((id) => ({ id, title: titleOf(id)?.title || "deleted memory", category_id: titleOf(id)?.category_id || null, status: titleOf(id)?.status || "" }))).map((u) => (
                      <button key={u.id} className="chip hover:text-ink" onClick={() => s.select(u.id)}>
                        <CategoryDot color={u.category_id ? s.catById.get(u.category_id)?.color : undefined} size={6} />
                        <span className="truncate max-w-[200px]">{u.title}</span>{u.status === "assumption" && <span className="text-amber-300">?</span>}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        ))}
        {busy && <div className="flex gap-2 items-center text-dim text-[13px]"><Spinner size={14} /> Searching your memories…</div>}
        <div ref={end} />
      </div>
      <form className="sticky bottom-0 pt-4" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <div className="glass rounded-2xl flex items-end gap-2 p-2">
          <textarea rows={1} value={text} onChange={(e) => setText(e.target.value)} disabled={!s.me.features.ai}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
            placeholder={s.me.features.ai ? "Ask about your goals, projects, decisions…" : "AI not configured"} className="flex-1 bg-transparent outline-none resize-none px-2 py-2 text-[14px] max-h-40" />
          <button className="btn btn-primary !p-2.5" disabled={busy || !text.trim()}><Send size={16} /></button>
        </div>
      </form>
    </div>
  );
}
