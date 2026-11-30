"use client";

import { useEffect, useState } from "react";
import { Plus, Search } from "lucide-react";
import { api, qs, timeAgo } from "../api";
import { useStore } from "../store";
import { CategoryDot, Empty, Importance, Spinner, StatusBadge, ViewHeader } from "../ui";
import { MEMORY_KINDS, MEMORY_STATUSES } from "@/lib/types";
import type { SearchResult } from "@/lib/search";

export default function MemoriesView({ preset }: { preset?: { kind?: string; category?: string } }) {
  const s = useStore();
  const [q, setQ] = useState("");
  const [category, setCategory] = useState(preset?.category || "");
  const [kind, setKind] = useState(preset?.kind || "");
  const [status, setStatus] = useState("confirmed,assumption,outdated");
  const [minImp, setMinImp] = useState("");
  const [tag, setTag] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState("updated");
  const [rows, setRows] = useState<SearchResult[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(true);
  const PAGE = 50;

  useEffect(() => { setPage(0); }, [q, category, kind, status, minImp, tag, from, to, sort]);
  useEffect(() => {
    const ctl = new AbortController();
    setBusy(true);
    const t = setTimeout(() => {
      api<{ results: SearchResult[]; total: number }>(`/api/memories${qs({ q, category, kind, status, minImportance: minImp, tags: tag, from, to, sort: q && sort === "updated" ? "relevance" : sort, limit: PAGE, offset: page * PAGE })}`, { signal: ctl.signal })
        .then((r) => { setRows(r.results); setTotal(r.total); })
        .catch(() => {})
        .finally(() => setBusy(false));
    }, 150);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q, category, kind, status, minImp, tag, from, to, sort, page, s.graph]);

  return (
    <div>
      <ViewHeader title="All Memories" subtitle={`${total} memories`} actions={<button className="btn btn-primary" onClick={() => s.openEditor({ memory: null })}><Plus size={15} /> New</button>} />
      <div className="glass rounded-2xl p-3 mb-4 space-y-2">
        <div className="flex items-center gap-2 px-1"><Search size={15} className="text-dim" /><input className="bg-transparent outline-none flex-1 py-1" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-2">
          <select className="input !py-1.5" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{s.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <select className="input !py-1.5 capitalize" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All types</option>{MEMORY_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}</select>
          <select className="input !py-1.5" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="confirmed,assumption,outdated">Active</option>
            {MEMORY_STATUSES.map((k) => <option key={k} value={k}>{k}</option>)}
            <option value="">All incl. archived</option>
          </select>
          <select className="input !py-1.5" value={minImp} onChange={(e) => setMinImp(e.target.value)}><option value="">Any importance</option>{[2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}+</option>)}</select>
          <input className="input !py-1.5" placeholder="tag" value={tag} onChange={(e) => setTag(e.target.value)} />
          <input type="date" className="input !py-1.5" value={from} onChange={(e) => setFrom(e.target.value)} title="Updated from" />
          <input type="date" className="input !py-1.5" value={to} onChange={(e) => setTo(e.target.value)} title="Updated until" />
          <select className="input !py-1.5" value={sort} onChange={(e) => setSort(e.target.value)}><option value="updated">Recently updated</option><option value="created">Newest</option><option value="importance">Importance</option><option value="relevance">Relevance</option></select>
        </div>
      </div>
      {busy && rows.length === 0 ? <div className="flex justify-center py-10"><Spinner /></div> : rows.length === 0 ? <Empty title="No memories match">Adjust filters or create a new memory.</Empty> : (
        <div className="glass rounded-2xl divide-y divide-white/5 overflow-hidden">
          {rows.map((m) => {
            const c = m.category_id ? s.catById.get(m.category_id) : undefined;
            return (
              <button key={m.id} onClick={() => s.select(m.id)} className={`w-full text-left px-4 py-3 hover:bg-white/[0.03] flex gap-3 items-start ${s.selectedId === m.id ? "bg-violet-500/10" : ""}`}>
                <span className="mt-1.5"><CategoryDot color={c?.color} /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap"><span className="font-medium text-[14px]">{m.title}</span>{m.status !== "confirmed" && <StatusBadge status={m.status} />}{m.task_status === "done" && <span className="chip !text-emerald-300">done</span>}</div>
                  <div className="text-[12.5px] text-dim line-clamp-2 mt-0.5">{m.content}</div>
                  <div className="flex gap-2 text-[11px] text-faint mt-1 flex-wrap"><span>{c?.name || "Uncategorized"}</span><span className="capitalize">· {m.kind}</span><span>· {timeAgo(m.updated_at)}</span>{m.tags.slice(0, 4).map((t) => <span key={t}>#{t}</span>)}</div>
                </div>
                <Importance value={m.importance} />
              </button>
            );
          })}
        </div>
      )}
      {total > PAGE && (
        <div className="flex justify-center gap-2 mt-4">
          <button className="btn" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
          <span className="text-dim text-[13px] self-center">{page + 1} / {Math.ceil(total / PAGE)}</span>
          <button className="btn" disabled={(page + 1) * PAGE >= total} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </div>
  );
}
