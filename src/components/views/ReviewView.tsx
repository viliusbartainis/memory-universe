"use client";

import { useEffect, useState } from "react";
import { Check, X, ScanSearch, Inbox, Sparkles, GitMerge, AlertTriangle, Clock, Copy } from "lucide-react";
import { api, timeAgo } from "../api";
import { useStore } from "../store";
import { Empty, Spinner, StatusBadge, ViewHeader } from "../ui";
import type { Suggestion } from "@/lib/types";

const ICON: Record<string, React.ReactNode> = {
  new: <Sparkles size={14} className="text-violet-300" />,
  update: <GitMerge size={14} className="text-sky-300" />,
  duplicate: <Copy size={14} className="text-pink-300" />,
  contradiction: <AlertTriangle size={14} className="text-rose-300" />,
  outdated: <Clock size={14} className="text-amber-300" />,
};

const ACCEPT_LABEL: Record<string, (s: Suggestion) => string> = {
  new: () => "Add memory",
  update: (s) => (s.payload.memory ? "Apply update" : "Approve change"),
  duplicate: (s) => (s.payload.memory ? "Add anyway" : "Archive duplicate"),
  contradiction: (s) => (s.payload.memory ? "Replace old with new" : "Mark older as outdated"),
  outdated: () => "Mark outdated",
};

export default function ReviewView() {
  const s = useStore();
  const [items, setItems] = useState<Suggestion[]>([]);
  const [busy, setBusy] = useState(true);
  const [checking, setChecking] = useState(false);
  const [filter, setFilter] = useState("");

  const load = () => {
    setBusy(true);
    api<{ suggestions: Suggestion[] }>("/api/suggestions?status=pending").then((r) => setItems(r.suggestions)).catch(() => {}).finally(() => setBusy(false));
  };
  useEffect(load, []);

  const act = async (sg: Suggestion, action: "accept" | "dismiss") => {
    setItems((x) => x.filter((i) => i.id !== sg.id));
    try {
      await api(`/api/suggestions/${sg.id}`, { body: { action, edits: action === "accept" && sg.type === "duplicate" && sg.payload.memory ? { force_new: true } : undefined } });
      if (action === "accept") s.refresh();
      s.refreshPending();
    } catch (e) { s.toast((e as Error).message, "error"); load(); }
  };

  const bulk = async (action: "accept" | "dismiss") => {
    const list = visible.filter((i) => action === "dismiss" || i.type === "new");
    if (!list.length || !confirm(`${action === "accept" ? "Add" : "Dismiss"} ${list.length} suggestions?`)) return;
    for (const sg of list) await api(`/api/suggestions/${sg.id}`, { body: { action } }).catch(() => null);
    s.toast(`${list.length} suggestions ${action === "accept" ? "added" : "dismissed"}`);
    load(); s.refresh(); s.refreshPending();
  };

  const check = async () => {
    setChecking(true);
    try {
      const r = await api<{ issues: number; reviewed?: number; message?: string }>("/api/ai/check", { method: "POST" });
      s.toast(r.message || `Reviewed ${r.reviewed} memories — ${r.issues} new issues found`, "info");
      load(); s.refreshPending();
    } catch (e) { s.toast((e as Error).message, "error"); } finally { setChecking(false); }
  };

  const visible = filter ? items.filter((i) => i.type === filter) : items;
  const counts = items.reduce<Record<string, number>>((a, i) => ({ ...a, [i.type]: (a[i.type] || 0) + 1 }), {});

  return (
    <div>
      <ViewHeader title="Review inbox" subtitle="AI and automation never change your memories silently — approve or dismiss here."
        actions={<>
          <button className="btn" onClick={check} disabled={checking || !s.me.features.ai} title={s.me.features.ai ? "Find contradictions, outdated and duplicate memories" : "Requires ANTHROPIC_API_KEY"}>{checking ? <Spinner size={14} /> : <ScanSearch size={14} />} Check consistency</button>
          {visible.some((i) => i.type === "new") && <button className="btn" onClick={() => bulk("accept")}><Check size={14} /> Add all new</button>}
          {visible.length > 0 && <button className="btn" onClick={() => bulk("dismiss")}><X size={14} /> Dismiss all</button>}
        </>} />
      {items.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-4">
          <button className={`chip ${!filter ? "!text-white !border-violet-400/40" : ""}`} onClick={() => setFilter("")}>All {items.length}</button>
          {Object.entries(counts).map(([t, n]) => <button key={t} className={`chip capitalize ${filter === t ? "!text-white !border-violet-400/40" : ""}`} onClick={() => setFilter(t)}>{ICON[t]} {t} {n}</button>)}
        </div>
      )}
      {busy ? <div className="flex justify-center py-10"><Spinner /></div> : visible.length === 0 ? <Empty icon={<Inbox size={28} />} title="Inbox zero">Imports and consistency checks will place suggestions here.</Empty> : (
        <div className="space-y-2">
          {visible.map((sg) => {
            const m = sg.payload.memory as { title?: string; content?: string; category?: string; importance?: number; status?: string; kind?: string } | undefined;
            const fix = sg.payload.suggested_fix as string | undefined;
            return (
              <div key={sg.id} className="glass rounded-2xl p-4 fade-up">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5">{ICON[sg.type]}</span>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-[14px]">{sg.title}</div>
                    {m?.content && <div className="text-[13px] text-dim mt-1 whitespace-pre-wrap">{m.content}</div>}
                    {m && <div className="flex flex-wrap gap-1.5 mt-2">{m.category && <span className="chip">{m.category}</span>}{m.kind && <span className="chip capitalize">{m.kind}</span>}{m.status && <StatusBadge status={m.status} />}{m.importance && <span className="chip">importance {m.importance}</span>}</div>}
                    {sg.detail && <div className="text-[12px] text-faint mt-2 italic">{sg.detail}</div>}
                    {fix && <div className="text-[12.5px] text-sky-200/90 mt-2">Suggested: {fix}</div>}
                    {sg.memory_ids.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {sg.memory_ids.map((id) => {
                          const n = s.graph.nodes.find((x) => x.id === id);
                          return n ? <button key={id} className="chip hover:text-ink" onClick={() => s.select(id)}>↗ {n.title}</button> : null;
                        })}
                      </div>
                    )}
                    <div className="text-[11px] text-faint mt-2">{timeAgo(sg.created_at)}</div>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-1.5 shrink-0">
                    <button className="btn btn-primary !py-1.5" onClick={() => act(sg, "accept")}><Check size={14} /> {ACCEPT_LABEL[sg.type]?.(sg) ?? "Accept"}</button>
                    <button className="btn !py-1.5" onClick={() => act(sg, "dismiss")}><X size={14} /> Dismiss</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
