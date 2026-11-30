"use client";

import { useEffect, useRef, useState } from "react";
import { Upload, FileJson, FileText, MessageSquareText, Download, DatabaseBackup, RotateCcw, Archive, CheckSquare, Square } from "lucide-react";
import { api, download, fmtDate, timeAgo } from "../api";
import { useStore } from "../store";
import { Spinner, ViewHeader } from "../ui";
import { Markdown } from "../Markdown";
import { parseConversationExport, conversationToText, type ParsedConversation } from "@/lib/parsers";

interface ImportRow { id: string; source: string; title: string; summary: string | null; stats: Record<string, unknown>; status: string; created_at: string }
interface BackupRow { id: string; reason: string; created_at: string; memories: number; bytes: number }

export default function ImportExportView() {
  const s = useStore();
  const [tab, setTab] = useState<"chats" | "paste" | "files">("chats");
  const [convs, setConvs] = useState<ParsedConversation[]>([]);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [paste, setPaste] = useState("");
  const [pasteTitle, setPasteTitle] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [imports, setImports] = useState<ImportRow[]>([]);
  const [backups, setBackups] = useState<BackupRow[]>([]);
  const [lastSummary, setLastSummary] = useState<string | null>(null);
  const chatFile = useRef<HTMLInputElement>(null);
  const dataFile = useRef<HTMLInputElement>(null);

  const loadLists = () => {
    api<{ imports: ImportRow[] }>("/api/imports").then((r) => setImports(r.imports)).catch(() => {});
    api<{ backups: BackupRow[] }>("/api/backups").then((r) => setBackups(r.backups)).catch(() => {});
  };
  useEffect(loadLists, []);

  const onChatFile = async (f: File) => {
    try {
      const text = await f.text();
      const parsed = parseConversationExport(text);
      if (!parsed.length) throw new Error("No conversations found in this file.");
      setConvs(parsed);
      setPicked(new Set());
      s.toast(`Found ${parsed.length} conversations — pick the ones worth remembering`, "info");
    } catch (e) { s.toast(`Could not read file: ${(e as Error).message}`, "error"); }
  };

  const selectedChars = [...picked].reduce((n, i) => n + conversationToText(convs[i]).length, 0);

  const runImport = async (body: unknown, label: string) => {
    setBusy(label);
    try {
      const r = await api<{ suggestions?: number; summary?: string; created?: number; skipped?: number; links?: number }>("/api/import", { body });
      if (r.suggestions !== undefined) {
        s.toast(`Extracted ${r.suggestions} candidate memories — review them in the inbox`);
        setLastSummary(r.summary || null);
        s.refreshPending();
      } else s.toast(`Imported ${r.created ?? 1} memories${r.skipped ? `, skipped ${r.skipped} duplicates` : ""}`);
      await s.refresh();
      loadLists();
      return true;
    } catch (e) { s.toast((e as Error).message, "error"); return false; }
    finally { setBusy(null); }
  };

  const importPicked = async () => {
    const list = [...picked].map((i) => convs[i]);
    if (await runImport({ type: "conversations", conversations: list, source: "conversation export" }, "chats")) setPicked(new Set());
  };

  const onDataFile = async (f: File) => {
    const text = await f.text();
    if (/\.json$/i.test(f.name)) {
      let data: unknown;
      try { data = JSON.parse(text); } catch { s.toast("Invalid JSON file", "error"); return; }
      if ((data as { format?: string }).format === "memory-universe") await runImport({ type: "json", data }, "file");
      else {
        try { const c = parseConversationExport(text); if (c.length) { setConvs(c); setTab("chats"); s.toast(`This looks like a chat export: ${c.length} conversations found`, "info"); return; } } catch {}
        s.toast("Unknown JSON format. Use a Memory Universe export or a ChatGPT/Claude conversations.json.", "error");
      }
    } else await runImport({ type: "markdown", text, fileName: f.name }, "file");
  };

  const backupNow = async () => {
    setBusy("backup");
    try { const r = await api<{ memories: number }>("/api/backups", { method: "POST" }); s.toast(`Backup created (${r.memories} memories)`); loadLists(); }
    catch (e) { s.toast((e as Error).message, "error"); } finally { setBusy(null); }
  };
  const restore = async (b: BackupRow) => {
    if (!confirm(`Restore backup from ${fmtDate(b.created_at)}? Missing memories are re-created; existing ones stay untouched.`)) return;
    setBusy("restore");
    try { const r = await api<{ created: number }>(`/api/backups/${b.id}`, { method: "POST" }); s.toast(`Restored ${r.created} memories`); await s.refresh(); loadLists(); }
    catch (e) { s.toast((e as Error).message, "error"); } finally { setBusy(null); }
  };

  return (
    <div className="space-y-8">
      <ViewHeader title="Import & Export" subtitle="Bring knowledge in. Take it anywhere. Nothing is overwritten silently." />

      <section className="glass rounded-2xl p-5">
        <div className="flex flex-wrap gap-1 mb-4">
          {([["chats", "AI conversation exports", MessageSquareText], ["paste", "Paste a conversation", FileText], ["files", "Markdown / JSON", FileJson]] as const).map(([k, l, I]) => (
            <button key={k} onClick={() => setTab(k)} className={`btn ${tab === k ? "!bg-violet-500/20 !border-violet-400/40" : "btn-ghost"}`}><I size={14} /> {l}</button>
          ))}
        </div>

        {tab === "chats" && (
          <div>
            <p className="text-[13px] text-dim mb-3">Upload <code>conversations.json</code> from ChatGPT (Settings → Data controls → Export) or Claude (Settings → Privacy → Export data). The file is parsed <b>in your browser</b>; only conversations you select are sent for AI extraction. Results land in the Review inbox as suggestions{!s.me.features.ai && " — requires ANTHROPIC_API_KEY on the server"}.</p>
            <input ref={chatFile} type="file" accept=".json,application/json" className="hidden" onChange={(e) => e.target.files?.[0] && onChatFile(e.target.files[0])} />
            <button className="btn" onClick={() => chatFile.current?.click()}><Upload size={14} /> Choose conversations.json</button>
            {convs.length > 0 && (
              <div className="mt-4">
                <div className="flex items-center gap-2 mb-2 text-[12px] text-dim">
                  <button className="btn btn-ghost !py-1" onClick={() => setPicked(picked.size === convs.length ? new Set() : new Set(convs.map((_, i) => i)))}>{picked.size === convs.length ? "Select none" : "Select all"}</button>
                  <span>{picked.size} selected · {Math.round(selectedChars / 1000)}k chars {selectedChars > 600000 && <span className="text-rose-300">(max 600k)</span>}</span>
                </div>
                <div className="max-h-72 overflow-y-auto scroll-thin glass-soft rounded-xl divide-y divide-white/5">
                  {convs.map((c, i) => (
                    <button key={i} onClick={() => setPicked((p) => { const n = new Set(p); if (n.has(i)) n.delete(i); else n.add(i); return n; })} className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-white/5">
                      {picked.has(i) ? <CheckSquare size={15} className="text-violet-300 shrink-0" /> : <Square size={15} className="text-faint shrink-0" />}
                      <span className="truncate text-[13px] flex-1">{c.title}</span>
                      <span className="text-[11px] text-faint shrink-0">{c.messages.length} msgs{c.created_at ? ` · ${new Date(c.created_at).toLocaleDateString()}` : ""}</span>
                    </button>
                  ))}
                </div>
                <button className="btn btn-primary mt-3" disabled={!picked.size || !!busy || !s.me.features.ai || selectedChars > 600000} onClick={importPicked}>
                  {busy === "chats" ? <><Spinner size={14} /> Extracting… (can take a minute)</> : `Extract memories from ${picked.size} conversation${picked.size === 1 ? "" : "s"}`}
                </button>
              </div>
            )}
          </div>
        )}

        {tab === "paste" && (
          <div className="space-y-3">
            <p className="text-[13px] text-dim">Paste any conversation (e.g. “User: … / Assistant: …”) or notes. AI extracts durable facts, preferences and decisions, compares them to existing memories, and flags duplicates or contradictions.</p>
            <input className="input" placeholder="Title (optional)" value={pasteTitle} onChange={(e) => setPasteTitle(e.target.value)} />
            <textarea className="input min-h-[180px] scroll-thin" placeholder="Paste here…" value={paste} onChange={(e) => setPaste(e.target.value)} />
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-primary" disabled={!paste.trim() || !!busy || !s.me.features.ai} onClick={async () => { if (await runImport({ type: "transcript", text: paste, title: pasteTitle || "Pasted conversation" }, "paste")) setPaste(""); }}>
                {busy === "paste" ? <><Spinner size={14} /> Extracting…</> : "Extract memories with AI"}
              </button>
              <button className="btn" disabled={!paste.trim() || !!busy} onClick={async () => { if (await runImport({ type: "raw-note", text: paste, title: pasteTitle || "Imported note" }, "raw")) setPaste(""); }}>Save as one raw note (no AI)</button>
            </div>
          </div>
        )}

        {tab === "files" && (
          <div className="space-y-3">
            <p className="text-[13px] text-dim"><b>Markdown</b> (.md, e.g. Obsidian notes): <code># Heading</code> = category, <code>## Heading</code> = one memory; optional line <code>kind: decision | importance: 4 | tags: a, b</code>. Without <code>##</code> headings each <code>#</code> section (or the whole file) becomes a memory. <b>JSON</b>: a Memory Universe export (merged without overwriting). A backup is created automatically before each import.</p>
            <input ref={dataFile} type="file" accept=".md,.markdown,.txt,.json" className="hidden" onChange={(e) => e.target.files?.[0] && onDataFile(e.target.files[0])} />
            <button className="btn" disabled={!!busy} onClick={() => dataFile.current?.click()}>{busy === "file" ? <Spinner size={14} /> : <Upload size={14} />} Choose .md or .json file</button>
          </div>
        )}
        {lastSummary && (
          <div className="mt-5 glass-soft rounded-xl p-4">
            <div className="flex items-center justify-between mb-2"><span className="text-[12px] uppercase tracking-wider text-faint">Conversation summary</span><button className="btn btn-primary !py-1" onClick={() => s.setView("review")}>Review suggestions →</button></div>
            <Markdown text={lastSummary} className="text-[13px]" />
          </div>
        )}
      </section>

      <section>
        <h2 className="text-[15px] font-semibold mb-3">Export</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            ["json", "JSON (full)", "Everything incl. links — re-importable"],
            ["markdown", "Markdown", "Obsidian-friendly, re-importable"],
            ["claude-md", "CLAUDE.md", "Working context for Claude Code"],
            ["memory-md", "MEMORY.md", "Complete knowledge base"],
          ].map(([f, t, d]) => (
            <button key={f} onClick={() => download(`/api/export?format=${f}`)} className="glass rounded-2xl p-4 text-left hover:border-violet-400/30 transition">
              <Download size={16} className="text-violet-300 mb-2" /><div className="font-medium text-[14px]">{t}</div><div className="text-[12px] text-dim">{d}</div>
            </button>
          ))}
        </div>
      </section>

      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[15px] font-semibold">Backups</h2>
          <button className="btn" onClick={backupNow} disabled={!!busy}>{busy === "backup" ? <Spinner size={14} /> : <DatabaseBackup size={14} />} Back up now</button>
        </div>
        <p className="text-[12px] text-faint mb-2">Automatic daily backup when you use the app · before every import/restore · every deleted memory. Last 30 kept (plus deletions).</p>
        <div className="glass rounded-2xl divide-y divide-white/5 overflow-hidden">
          {backups.length === 0 && <div className="p-4 text-[13px] text-dim">No backups yet.</div>}
          {backups.map((b) => (
            <div key={b.id} className="flex items-center gap-3 px-4 py-2.5 text-[13px]">
              <Archive size={14} className="text-faint shrink-0" />
              <div className="min-w-0 flex-1"><div className="truncate">{b.reason}</div><div className="text-[11px] text-faint">{fmtDate(b.created_at)} · {b.memories} memories · {Math.round(b.bytes / 1024)} KB</div></div>
              <button className="btn btn-ghost !p-1.5" title="Download" onClick={() => download(`/api/backups/${b.id}`)}><Download size={14} /></button>
              <button className="btn btn-ghost !p-1.5" title="Restore (merge)" onClick={() => restore(b)} disabled={!!busy}><RotateCcw size={14} /></button>
            </div>
          ))}
        </div>
      </section>

      {imports.length > 0 && (
        <section>
          <h2 className="text-[15px] font-semibold mb-3">Import history</h2>
          <div className="glass rounded-2xl divide-y divide-white/5 overflow-hidden">
            {imports.map((i) => (
              <details key={i.id} className="px-4 py-2.5 text-[13px]">
                <summary className="cursor-pointer flex items-center gap-2"><span className="chip">{i.source}</span><span className="truncate flex-1">{i.title}</span>
                  <span className={`text-[11px] ${i.status === "failed" ? "text-rose-300" : "text-faint"}`}>{i.status} · {timeAgo(i.created_at)}</span></summary>
                <div className="mt-2 text-[12px] text-dim">{Object.entries(i.stats).map(([k, v]) => `${k}: ${v}`).join(" · ")}</div>
                {i.summary && <Markdown text={i.summary} className="text-[12.5px] mt-2" />}
              </details>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
