"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Box, Square, Maximize2, Filter, Plus, Upload, Sparkles, Search, X, Eye, EyeOff } from "lucide-react";
import { useStore } from "../store";
import { api } from "../api";
import { CategoryDot, Spinner } from "../ui";
import { buildGraph, neighborsOf, type GNode, type UniverseFilters } from "./graphUtils";
import type { GraphHandle } from "./Graph3D";
import type { SearchResult } from "@/lib/search";

const Graph3D = dynamic(() => import("./Graph3D"), { ssr: false, loading: () => <Center><Spinner /> Rendering galaxy…</Center> });
const Graph2D = dynamic(() => import("./Graph2D"), { ssr: false, loading: () => <Center><Spinner /></Center> });

function Center({ children }: { children: React.ReactNode }) {
  return <div className="absolute inset-0 flex items-center justify-center gap-3 text-dim">{children}</div>;
}

export default function Universe() {
  const s = useStore();
  const { graph, catById, categories, settings, selectedId, select, focusTick, highlightIds, setHighlightIds, graphLoading } = s;
  const wrap = useRef<HTMLDivElement>(null);
  const graphRef = useRef<GraphHandle>(null);
  const prevNodes = useRef(new Map<string, GNode>());
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [filters, setFilters] = useState<UniverseFilters>({ hiddenCategories: new Set(), showArchived: false, showOutdated: true, minImportance: 1 });
  const [showFilters, setShowFilters] = useState(false);
  const [q, setQ] = useState("");
  const [matches, setMatches] = useState<SearchResult[]>([]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const data = useMemo(() => buildGraph(graph, catById, filters, prevNodes.current), [graph, catById, filters]);
  const neighbors = useMemo(() => neighborsOf(selectedId, data.links), [selectedId, data.links]);

  // Large graphs on weak devices: 2D canvas is much lighter than WebGL meshes.
  const forced2D = (settings.resolvedQuality === "low" && data.nodes.length > 1500) || (settings.resolvedQuality === "medium" && data.nodes.length > 4000);
  const mode = forced2D ? "2d" : settings.graphMode || "3d";

  useEffect(() => {
    if (!selectedId || !focusTick) return;
    const t = setTimeout(() => graphRef.current?.flyTo(selectedId), 250);
    return () => clearTimeout(t);
  }, [focusTick, selectedId]);

  // Universe search: highlights matching stars
  useEffect(() => {
    if (!q.trim()) { setMatches([]); setHighlightIds(null); return; }
    const ctl = new AbortController();
    const t = setTimeout(() => {
      api<{ results: SearchResult[] }>(`/api/search?q=${encodeURIComponent(q)}&limit=40`, { signal: ctl.signal })
        .then((r) => { setMatches(r.results); setHighlightIds(new Set(r.results.map((x) => x.id))); })
        .catch(() => {});
    }, 180);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q, setHighlightIds]);

  const toggleCat = (id: string) => setFilters((f) => {
    const h = new Set(f.hiddenCategories);
    if (h.has(id)) h.delete(id); else h.add(id);
    return { ...f, hiddenCategories: h };
  });

  const usedCats = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of graph.nodes) counts.set(n.category_id || "none", (counts.get(n.category_id || "none") || 0) + 1);
    return categories.filter((c) => counts.get(c.id)).map((c) => ({ ...c, n: counts.get(c.id)! }));
  }, [graph.nodes, categories]);

  const common = {
    nodes: data.nodes, links: data.links, categories, selectedId, neighbors, highlight: highlightIds,
    quality: settings.resolvedQuality, animations: !!settings.animations, showLabels: settings.showLabels !== false,
    width: size.w, height: size.h, onSelect: select,
  };

  return (
    <div ref={wrap} className="absolute inset-0 overflow-hidden bg-space">
      {size.w > 0 && !graphLoading && graph.nodes.length > 0 && (
        mode === "3d" ? <Graph3D ref={graphRef} {...common} key={`3d-${settings.resolvedQuality}`} /> : <Graph2D ref={graphRef} {...common} />
      )}
      {graphLoading && <Center><Spinner /> Loading memories…</Center>}
      {!graphLoading && graph.nodes.length === 0 && <EmptyUniverse />}

      {/* Top bar */}
      <div className="absolute top-3 left-14 md:left-4 right-4 flex flex-wrap items-start gap-2 pointer-events-none">
        <div className="glass rounded-xl flex items-center gap-2 px-3 py-1.5 pointer-events-auto w-full sm:w-80">
          <Search size={15} className="text-dim shrink-0" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find stars…" className="bg-transparent outline-none flex-1 text-[13px] min-w-0" />
          {q && <button onClick={() => setQ("")} className="text-dim hover:text-ink"><X size={14} /></button>}
        </div>
        <div className="flex gap-2 pointer-events-auto ml-auto">
          <div className="glass rounded-xl flex p-1" role="group" aria-label="Graph mode">
            <button className={`btn btn-ghost !px-2.5 !py-1 ${mode === "3d" ? "!bg-violet-500/20 !text-white" : "!text-dim"}`} disabled={forced2D} onClick={() => s.updateSettings({ graphMode: "3d" })} title={forced2D ? "3D disabled for large graphs in low quality mode" : "3D galaxy"}><Box size={14} /> 3D</button>
            <button className={`btn btn-ghost !px-2.5 !py-1 ${mode === "2d" ? "!bg-violet-500/20 !text-white" : "!text-dim"}`} onClick={() => s.updateSettings({ graphMode: "2d" })} title="2D map (lighter)"><Square size={14} /> 2D</button>
          </div>
          <button className={`btn glass !p-2 ${showFilters ? "!text-violet-200" : ""}`} onClick={() => setShowFilters((v) => !v)} title="Filters"><Filter size={15} /></button>
          <button className="btn glass !p-2" onClick={() => graphRef.current?.fit()} title="Fit all stars"><Maximize2 size={15} /></button>
        </div>
      </div>

      {/* Search results */}
      {q && matches.length > 0 && (
        <div className="absolute top-16 left-4 w-[calc(100%-2rem)] sm:w-80 glass rounded-xl max-h-[45vh] overflow-y-auto scroll-thin fade-up">
          <div className="px-3 pt-2 pb-1 text-[11px] text-faint">{matches.length} matching stars highlighted</div>
          {matches.map((m) => (
            <button key={m.id} className="w-full text-left px-3 py-2 hover:bg-white/5 flex items-center gap-2" onClick={() => s.focus(m.id)}>
              <CategoryDot color={m.category_id ? catById.get(m.category_id)?.color : undefined} />
              <span className="truncate text-[13px]">{m.title}</span>
            </button>
          ))}
        </div>
      )}

      {/* Filters */}
      {showFilters && (
        <div className="absolute top-16 right-4 w-72 glass rounded-xl p-3 fade-up max-h-[70vh] overflow-y-auto scroll-thin">
          <div className="text-[12px] text-dim mb-2">Categories</div>
          <div className="space-y-0.5 mb-3">
            {usedCats.map((c) => {
              const hidden = filters.hiddenCategories.has(c.id);
              return (
                <button key={c.id} onClick={() => toggleCat(c.id)} className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white/5 text-[13px] ${hidden ? "opacity-40" : ""}`}>
                  <CategoryDot color={c.color} /><span className="truncate">{c.name}</span>
                  <span className="ml-auto text-faint text-[11px]">{c.n}</span>{hidden ? <EyeOff size={12} /> : <Eye size={12} className="text-faint" />}
                </button>
              );
            })}
            {usedCats.length === 0 && <div className="text-faint text-[12px]">No categories in use yet.</div>}
          </div>
          <label className="flex items-center justify-between text-[13px] py-1"><span>Min importance</span>
            <select className="input !w-auto !py-1" value={filters.minImportance} onChange={(e) => setFilters({ ...filters, minImportance: +e.target.value })}>
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}+</option>)}
            </select>
          </label>
          <label className="flex items-center justify-between text-[13px] py-1"><span>Show outdated</span><input type="checkbox" checked={filters.showOutdated} onChange={(e) => setFilters({ ...filters, showOutdated: e.target.checked })} /></label>
          <label className="flex items-center justify-between text-[13px] py-1"><span>Show archived</span><input type="checkbox" checked={filters.showArchived} onChange={(e) => setFilters({ ...filters, showArchived: e.target.checked })} /></label>
          {forced2D && <p className="text-[11px] text-amber-200/80 mt-2">Large universe on this device → 2D map for smooth performance. Raise quality in Settings to force 3D.</p>}
        </div>
      )}

      {/* Legend + stats */}
      {graph.nodes.length > 0 && (
        <div className="absolute bottom-4 left-4 hidden sm:flex flex-wrap gap-1.5 max-w-[60%] pointer-events-none">
          {usedCats.slice(0, 10).map((c) => (
            <span key={c.id} className="chip glass !bg-transparent"><CategoryDot color={c.color} size={6} />{c.name}</span>
          ))}
        </div>
      )}
      <div className="absolute bottom-4 right-4 flex items-center gap-2">
        <span className="hidden sm:inline text-[11px] text-faint">{data.nodes.length} stars · {data.links.length} links · {mode.toUpperCase()} · {settings.resolvedQuality}</span>
        <button className="btn btn-primary !rounded-full !p-3 shadow-[0_0_30px_rgba(139,92,246,0.5)]" onClick={() => s.openEditor({ memory: null })} title="New memory"><Plus size={18} /></button>
      </div>
    </div>
  );
}

function EmptyUniverse() {
  const s = useStore();
  return (
    <div className="absolute inset-0 space-bg flex items-center justify-center p-6">
      <div className="relative glass rounded-3xl p-8 max-w-md text-center fade-up">
        <div className="mx-auto mb-5 w-16 h-16 rounded-full bg-[radial-gradient(circle,#fff_0%,#c4b5fd_25%,#7c3aed_60%,transparent_72%)] shadow-[0_0_60px_#8b5cf6] pulse-glow" />
        <h2 className="text-lg font-semibold mb-1">Your universe is empty</h2>
        <p className="text-dim text-[13px] mb-6">Every memory you add becomes a star. Related memories connect automatically. Nothing here is invented — only what you store.</p>
        <div className="flex flex-col sm:flex-row gap-2 justify-center">
          <button className="btn btn-primary" onClick={() => s.openEditor({ memory: null })}><Sparkles size={15} /> Create first memory</button>
          <button className="btn" onClick={() => s.setView("import")}><Upload size={15} /> Import notes or chats</button>
        </div>
      </div>
    </div>
  );
}
