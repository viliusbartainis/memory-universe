"use client";

import { useCallback, useEffect, useState } from "react";
import { X, Pencil, Trash2, Link2, History, RotateCcw, Calendar, Tag, Gauge, FolderKanban, Unlink, Plus, Crosshair } from "lucide-react";
import { api, fmtDate, timeAgo } from "./api";
import { useStore } from "./store";
import { CategoryDot, Importance, Spinner, StatusBadge } from "./ui";
import { Markdown } from "./Markdown";
import type { Memory } from "@/lib/types";

interface Detail {
  memory: Memory;
  links: { id: string; kind: string; strength: number; auto: boolean; other_id: string; other_title: string; other_category_id: string | null; direction: string }[];
  revisions: { version: number; changed_by: string; change_note: string | null; created_at: string; snapshot: Partial<Memory> }[];
  children: { id: string; title: string; kind: string; task_status: string | null }[];
  project: { id: string; title: string } | null;
}

export default function MemoryPanel({ id }: { id: string }) {
  const s = useStore();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<"info" | "history">("info");
  const [linking, setLinking] = useState(false);

  const load = useCallback(() => {
    api<Detail>(`/api/memories/${id}`).then(setD).catch((e) => setErr(e.message));
  }, [id]);
  useEffect(load, [load]);

  const del = async () => {
    if (!d || !confirm(`Delete “${d.memory.title}”? A backup copy is kept.`)) return;
    try {
      await api(`/api/memories/${id}`, { method: "DELETE" });
      s.toast("Memory deleted (backup kept)");
      s.select(null);
      s.refresh();
    } catch (e) { s.toast((e as Error).message, "error"); }
  };

  const restore = async (version: number) => {
    if (!confirm(`Restore version ${version}? The current version stays in history.`)) return;
    try {
      await api(`/api/memories/${id}/restore`, { body: { version } });
      s.toast(`Restored version ${version}`);
      load(); s.refresh();
    } catch (e) { s.toast((e as Error).message, "error"); }
  };

  const unlink = async (linkId: string) => {
    await api(`/api/links/${linkId}`, { method: "DELETE" }).catch((e) => s.toast(e.message, "error"));
    load(); s.refresh();
  };

  const toggleTask = async () => {
    if (!d) return;
    const next = d.memory.task_status === "done" ? "open" : "done";
    await api(`/api/memories/${id}`, { method: "PATCH", body: { task_status: next } });
    load(); s.refresh();
  };

  const m = d?.memory;
  const cat = m?.category_id ? s.catById.get(m.category_id) : undefined;

  return (
    <aside className="absolute z-30 top-0 right-0 h-full w-full sm:w-[420px] p-0 sm:p-3 slide-in">
      <div className="glass glass-solid h-full sm:rounded-2xl flex flex-col overflow-hidden">
        <div className="flex items-center gap-2 px-4 pt-4 pb-2">
          {cat && <span className="chip"><CategoryDot color={cat.color} size={7} />{cat.name}</span>}
          {m && <StatusBadge status={m.status} />}
          <div className="ml-auto flex gap-1">
            {s.view !== "universe" && <button className="btn btn-ghost !p-1.5" onClick={() => s.focus(id)} title="Show in universe"><Crosshair size={15} /></button>}
            <button className="btn btn-ghost !p-1.5" onClick={() => m && s.openEditor({ memory: m })} title="Edit" disabled={!m}><Pencil size={15} /></button>
            <button className="btn btn-ghost btn-danger !p-1.5" onClick={del} title="Delete" disabled={!m}><Trash2 size={15} /></button>
            <button className="btn btn-ghost !p-1.5" onClick={() => s.select(null)} title="Close"><X size={16} /></button>
          </div>
        </div>
        {err && <div className="p-5 text-rose-300 text-sm">{err}</div>}
        {!d && !err && <div className="p-8 flex justify-center"><Spinner /></div>}
        {m && d && (
          <>
            <div className="px-5 pb-3">
              <h2 className="text-[19px] font-semibold leading-snug tracking-tight" style={{ textShadow: `0 0 24px ${cat?.color || "#a78bfa"}55` }}>{m.title}</h2>
              <div className="flex items-center gap-3 mt-2 text-[12px] text-dim">
                <Importance value={m.importance} />
                <span className="capitalize">{m.kind}</span>
                {(m.kind === "task" || m.kind === "goal") && (
                  <button className={`chip ${m.task_status === "done" ? "!text-emerald-300" : ""}`} onClick={toggleTask}>{m.task_status === "done" ? "✓ done" : m.task_status || "open"}</button>
                )}
                <span>v{m.version}</span>
              </div>
            </div>
            <div className="flex gap-1 px-4 border-b border-white/5">
              {(["info", "history"] as const).map((t) => (
                <button key={t} onClick={() => setTab(t)} className={`px-3 py-2 text-[13px] border-b-2 -mb-px ${tab === t ? "border-violet-400 text-white" : "border-transparent text-dim hover:text-ink"}`}>
                  {t === "info" ? "Memory" : `History (${d.revisions.length})`}
                </button>
              ))}
            </div>
            <div className="flex-1 overflow-y-auto scroll-thin px-5 py-4 space-y-5">
              {tab === "info" ? (
                <>
                  {m.content.trim() ? <Markdown text={m.content} className="text-[13.5px]" /> : <p className="text-faint text-[13px] italic">No content.</p>}
                  {d.project && (
                    <button className="chip hover:text-ink" onClick={() => s.select(d.project!.id)}><FolderKanban size={12} /> {d.project.title}</button>
                  )}
                  {m.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 items-center"><Tag size={13} className="text-faint" />{m.tags.map((t) => <span key={t} className="chip">#{t}</span>)}</div>
                  )}
                  {d.children.length > 0 && (
                    <section>
                      <h3 className="text-[12px] uppercase tracking-wider text-faint mb-2">In this project ({d.children.length})</h3>
                      <div className="space-y-1">
                        {d.children.map((c) => (
                          <button key={c.id} onClick={() => s.select(c.id)} className="w-full text-left text-[13px] px-2.5 py-1.5 rounded-lg hover:bg-white/5 flex gap-2">
                            <span className="text-faint w-16 shrink-0 capitalize">{c.kind}</span><span className={`truncate ${c.task_status === "done" ? "line-through text-dim" : ""}`}>{c.title}</span>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                  <section>
                    <div className="flex items-center justify-between mb-2">
                      <h3 className="text-[12px] uppercase tracking-wider text-faint flex items-center gap-1.5"><Link2 size={12} /> Related memories ({d.links.length})</h3>
                      <button className="btn btn-ghost !py-0.5 !px-2 !text-[12px]" onClick={() => setLinking((v) => !v)}><Plus size={12} /> Link</button>
                    </div>
                    {linking && <LinkPicker sourceId={id} onDone={() => { setLinking(false); load(); s.refresh(); }} />}
                    <div className="space-y-1">
                      {d.links.map((l) => (
                        <div key={l.id} className="group flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/5">
                          <CategoryDot color={l.other_category_id ? s.catById.get(l.other_category_id)?.color : undefined} size={7} />
                          <button className="truncate text-[13px] text-left flex-1" onClick={() => s.select(l.other_id)}>{l.other_title}</button>
                          {l.kind !== "related" && <span className={`chip !text-[10.5px] ${l.kind === "contradicts" ? "!text-rose-300" : ""}`}>{l.kind.replace("_", " ")}</span>}
                          {l.auto && <span className="text-[10px] text-faint" title="Connected automatically">auto</span>}
                          <button className="opacity-0 group-hover:opacity-100 text-faint hover:text-rose-300" onClick={() => unlink(l.id)} title="Remove link"><Unlink size={13} /></button>
                        </div>
                      ))}
                      {d.links.length === 0 && <p className="text-faint text-[12.5px]">No connections yet.</p>}
                    </div>
                  </section>
                  <section className="grid grid-cols-2 gap-3 text-[12px]">
                    <Meta icon={<Calendar size={12} />} label="Created" value={fmtDate(m.created_at)} />
                    <Meta icon={<Calendar size={12} />} label="Updated" value={`${fmtDate(m.updated_at)}`} />
                    <Meta icon={<Gauge size={12} />} label="Importance" value={`${m.importance} / 5`} />
                    <Meta icon={<History size={12} />} label="Source" value={m.source} />
                    {m.due_at && <Meta icon={<Calendar size={12} />} label="Due" value={fmtDate(m.due_at)} />}
                  </section>
                </>
              ) : (
                <div className="space-y-2">
                  {d.revisions.map((r) => (
                    <div key={r.version} className="glass-soft rounded-xl p-3">
                      <div className="flex items-center gap-2 text-[12px]">
                        <span className="font-medium">v{r.version}</span>
                        <span className="chip !text-[10.5px]">{r.changed_by}</span>
                        <span className="text-faint">{timeAgo(r.created_at)}</span>
                        {r.version !== m.version && <button className="btn btn-ghost !py-0.5 !px-2 !text-[12px] ml-auto" onClick={() => restore(r.version)}><RotateCcw size={12} /> Restore</button>}
                        {r.version === m.version && <span className="ml-auto text-[11px] text-emerald-300">current</span>}
                      </div>
                      {r.change_note && <div className="text-[12px] text-dim mt-1">{r.change_note}</div>}
                      <div className="text-[12.5px] mt-2 font-medium">{r.snapshot.title}</div>
                      <div className="text-[12px] text-dim line-clamp-3 whitespace-pre-wrap">{r.snapshot.content}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
}

function Meta({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="glass-soft rounded-lg px-3 py-2 min-w-0">
      <div className="text-faint flex items-center gap-1.5">{icon}{label}</div>
      <div className="truncate mt-0.5" title={value}>{value}</div>
    </div>
  );
}

function LinkPicker({ sourceId, onDone }: { sourceId: string; onDone: () => void }) {
  const s = useStore();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("related");
  const [res, setRes] = useState<{ id: string; title: string }[]>([]);
  useEffect(() => {
    if (!q.trim()) { setRes([]); return; }
    const t = setTimeout(() => api<{ results: { id: string; title: string }[] }>(`/api/search?q=${encodeURIComponent(q)}&limit=8`).then((r) => setRes(r.results.filter((x) => x.id !== sourceId))).catch(() => {}), 150);
    return () => clearTimeout(t);
  }, [q, sourceId]);
  const link = async (target: string) => {
    try { await api("/api/links", { body: { source_id: sourceId, target_id: target, kind } }); s.toast("Linked"); onDone(); }
    catch (e) { s.toast((e as Error).message, "error"); }
  };
  return (
    <div className="glass-soft rounded-xl p-2 mb-2 space-y-2">
      <div className="flex gap-2">
        <input autoFocus className="input !py-1.5" placeholder="Search memory to link…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input !w-auto !py-1.5" value={kind} onChange={(e) => setKind(e.target.value)}>
          {["related", "part_of", "supersedes", "contradicts", "duplicate"].map((k) => <option key={k} value={k}>{k.replace("_", " ")}</option>)}
        </select>
      </div>
      {res.map((r) => <button key={r.id} onClick={() => link(r.id)} className="block w-full text-left text-[13px] px-2 py-1 rounded hover:bg-white/5 truncate">{r.title}</button>)}
    </div>
  );
}
