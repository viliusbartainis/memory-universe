"use client";

import { useEffect, useRef, useState } from "react";
import { Search, SlidersHorizontal, Crosshair, CornerDownLeft } from "lucide-react";
import { api, qs, timeAgo } from "./api";
import { useStore, type View } from "./store";
import { CategoryDot, Spinner, StatusBadge } from "./ui";
import type { SearchResult } from "@/lib/search";

const JUMPS: { label: string; view: View }[] = [
  { label: "Go to AI Chat", view: "chat" }, { label: "Go to All Memories", view: "memories" }, { label: "Go to Projects", view: "projects" },
  { label: "Go to Tasks", view: "tasks" }, { label: "Go to Goals", view: "goals" }, { label: "Go to Import & Export", view: "import" },
  { label: "Go to Integrations", view: "integrations" }, { label: "Go to Settings", view: "settings" }, { label: "Go to Review inbox", view: "review" },
];

export default function CommandPalette() {
  const s = useStore();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [tag, setTag] = useState("");
  const [minImp, setMinImp] = useState("");
  const [from, setFrom] = useState("");
  const [showF, setShowF] = useState(false);
  const [res, setRes] = useState<SearchResult[]>([]);
  const [total, setTotal] = useState(0);
  const [semantic, setSemantic] = useState(false);
  const [busy, setBusy] = useState(false);
  const [idx, setIdx] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { if (s.paletteOpen) setTimeout(() => input.current?.focus(), 20); else setIdx(0); }, [s.paletteOpen]);

  useEffect(() => {
    if (!s.paletteOpen) return;
    const hasFilter = cat || tag || minImp || from;
    if (!q.trim() && !hasFilter) { setRes([]); setTotal(0); return; }
    const ctl = new AbortController();
    setBusy(true);
    const t = setTimeout(() => {
      api<{ results: SearchResult[]; total: number; semantic: boolean }>(`/api/search${qs({ q, category: cat, tags: tag, minImportance: minImp, from, limit: 30 })}`, { signal: ctl.signal })
        .then((r) => { setRes(r.results); setTotal(r.total); setSemantic(r.semantic); setIdx(0); })
        .catch(() => {})
        .finally(() => setBusy(false));
    }, 120);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q, cat, tag, minImp, from, s.paletteOpen]);

  if (!s.paletteOpen) return null;
  const close = () => s.setPaletteOpen(false);
  const jumps = q.trim() ? JUMPS.filter((j) => j.label.toLowerCase().includes(q.toLowerCase())).slice(0, 3) : [];
  const open = (r: SearchResult) => { close(); s.select(r.id); };
  const fly = (r: SearchResult) => { close(); s.focus(r.id); };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") close();
    else if (e.key === "ArrowDown") { e.preventDefault(); setIdx((i) => Math.min(i + 1, res.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Enter" && res[idx]) { e.preventDefault(); if (e.shiftKey) open(res[idx]); else fly(res[idx]); }
  };

  return (
    <div className="fixed inset-0 z-[55] bg-black/55 flex items-start justify-center p-3 sm:pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="glass glass-solid w-full max-w-2xl rounded-2xl overflow-hidden fade-up" onKeyDown={onKey}>
        <div className="flex items-center gap-3 px-4 py-3 border-b border-white/5">
          {busy ? <Spinner size={16} /> : <Search size={17} className="text-dim" />}
          <input ref={input} autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search memories, tags, ideas…" className="bg-transparent outline-none flex-1 text-[15px]" />
          <button className={`btn btn-ghost !p-1.5 ${showF ? "!text-violet-200" : ""}`} onClick={() => setShowF((v) => !v)} title="Filters"><SlidersHorizontal size={15} /></button>
          <span className="kbd hidden sm:inline">Esc</span>
        </div>
        {showF && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 px-4 py-3 border-b border-white/5">
            <select className="input !py-1.5" value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="">All categories</option>
              {s.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <input className="input !py-1.5" placeholder="tag" value={tag} onChange={(e) => setTag(e.target.value)} />
            <select className="input !py-1.5" value={minImp} onChange={(e) => setMinImp(e.target.value)}>
              <option value="">Any importance</option>
              {[2, 3, 4, 5].map((n) => <option key={n} value={n}>Importance {n}+</option>)}
            </select>
            <input type="date" className="input !py-1.5" value={from} onChange={(e) => setFrom(e.target.value)} title="Updated since" />
          </div>
        )}
        <div className="max-h-[55vh] overflow-y-auto scroll-thin py-1">
          {jumps.map((j) => (
            <button key={j.view} className="w-full text-left px-4 py-2 text-[13px] text-dim hover:bg-white/5" onClick={() => { close(); s.setView(j.view); }}>→ {j.label}</button>
          ))}
          {res.map((r, i) => {
            const c = r.category_id ? s.catById.get(r.category_id) : undefined;
            return (
              <div key={r.id} onMouseEnter={() => setIdx(i)} className={`group flex items-start gap-3 px-4 py-2.5 cursor-pointer ${i === idx ? "bg-violet-500/10" : ""}`} onClick={() => fly(r)}>
                <span className="mt-1.5"><CategoryDot color={c?.color} /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[14px]">{r.title}</span>
                    {r.status !== "confirmed" && <StatusBadge status={r.status} />}
                  </div>
                  <div className="text-[12px] text-dim truncate">{(r.snippet || r.content).replace(/\s+/g, " ").slice(0, 140)}</div>
                  <div className="text-[11px] text-faint mt-0.5 flex gap-2">{c?.name}<span>·</span>{timeAgo(r.updated_at)}{r.match.length > 0 && <><span>·</span>{r.match.join(" + ")}</>}</div>
                </div>
                <button className="btn btn-ghost !p-1 opacity-0 group-hover:opacity-100" title="Open details (Shift+Enter)" onClick={(e) => { e.stopPropagation(); open(r); }}><CornerDownLeft size={14} /></button>
                <Crosshair size={14} className="text-faint mt-1 opacity-0 group-hover:opacity-100" />
              </div>
            );
          })}
          {!busy && (q || cat || tag || minImp || from) && res.length === 0 && <div className="px-4 py-8 text-center text-dim text-[13px]">No memories found.</div>}
          {!q && !res.length && <div className="px-4 py-6 text-[12.5px] text-faint">Type to search instantly. <span className="kbd">Enter</span> flies to the star, <span className="kbd">Shift Enter</span> opens it.</div>}
        </div>
        {res.length > 0 && <div className="px-4 py-2 border-t border-white/5 text-[11px] text-faint">{total} results · keyword + fuzzy{semantic ? " + semantic" : ""}</div>}
      </div>
    </div>
  );
}
