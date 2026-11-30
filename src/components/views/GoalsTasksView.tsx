"use client";

import { useEffect, useState } from "react";
import { Plus, Target, CheckSquare, Circle, CheckCircle2, Clock } from "lucide-react";
import { api, qs, timeAgo } from "../api";
import { useStore } from "../store";
import { CategoryDot, Empty, Importance, Spinner, ViewHeader } from "../ui";
import type { Memory } from "@/lib/types";

export default function GoalsTasksView({ mode }: { mode: "goal" | "task" }) {
  const s = useStore();
  const [rows, setRows] = useState<Memory[]>([]);
  const [busy, setBusy] = useState(true);
  const [showDone, setShowDone] = useState(false);

  useEffect(() => {
    setBusy(true);
    api<{ results: Memory[] }>(`/api/memories${qs({ kind: mode, status: "confirmed,assumption,outdated", sort: "importance", limit: 500 })}`)
      .then((r) => setRows(r.results)).catch(() => {}).finally(() => setBusy(false));
  }, [mode, s.graph]);

  const setStatus = async (m: Memory, task_status: string) => {
    setRows((r) => r.map((x) => (x.id === m.id ? { ...x, task_status: task_status as Memory["task_status"] } : x)));
    try { await api(`/api/memories/${m.id}`, { method: "PATCH", body: { task_status } }); s.refresh(); }
    catch (e) { s.toast((e as Error).message, "error"); }
  };

  const groups = [
    { key: "in_progress", label: "In progress", icon: <Clock size={14} className="text-sky-300" /> },
    { key: "open", label: "Open", icon: <Circle size={14} className="text-violet-300" /> },
    ...(showDone ? [{ key: "done", label: "Done", icon: <CheckCircle2 size={14} className="text-emerald-300" /> }] : []),
  ];
  const label = mode === "goal" ? "Goals" : "Tasks";
  const catSlug = mode === "goal" ? "future-plans" : "tasks";

  return (
    <div>
      <ViewHeader title={label} subtitle={`${rows.filter((r) => r.task_status !== "done").length} active · ${rows.filter((r) => r.task_status === "done").length} done`}
        actions={<>
          <button className="btn" onClick={() => setShowDone((v) => !v)}>{showDone ? "Hide done" : "Show done"}</button>
          <button className="btn btn-primary" onClick={() => s.openEditor({ memory: null, defaults: { kind: mode, category_id: s.categories.find((c) => c.slug === catSlug)?.id ?? null } })}><Plus size={15} /> New {mode}</button>
        </>} />
      {busy ? <div className="flex justify-center py-10"><Spinner /></div> : rows.length === 0 ? (
        <Empty icon={mode === "goal" ? <Target size={28} /> : <CheckSquare size={28} />} title={`No ${label.toLowerCase()} yet`}>Create one, or let Claude add them through the integration.</Empty>
      ) : (
        <div className="space-y-6">
          {groups.map((g) => {
            const items = rows.filter((r) => (r.task_status || "open") === g.key);
            if (!items.length) return null;
            return (
              <section key={g.key}>
                <h2 className="flex items-center gap-2 text-[12px] uppercase tracking-wider text-faint mb-2">{g.icon}{g.label} ({items.length})</h2>
                <div className="glass rounded-2xl divide-y divide-white/5 overflow-hidden">
                  {items.map((m) => {
                    const c = m.category_id ? s.catById.get(m.category_id) : undefined;
                    const overdue = m.due_at && m.task_status !== "done" && new Date(m.due_at) < new Date();
                    return (
                      <div key={m.id} className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.03]">
                        <button onClick={() => setStatus(m, m.task_status === "done" ? "open" : "done")} title="Toggle done" className="shrink-0">
                          {m.task_status === "done" ? <CheckCircle2 size={18} className="text-emerald-300" /> : <Circle size={18} className="text-dim hover:text-violet-300" />}
                        </button>
                        <button className="min-w-0 flex-1 text-left" onClick={() => s.select(m.id)}>
                          <div className={`text-[14px] ${m.task_status === "done" ? "line-through text-dim" : ""}`}>{m.title}</div>
                          <div className="text-[11px] text-faint flex gap-2 mt-0.5 flex-wrap"><span className="flex items-center gap-1"><CategoryDot color={c?.color} size={6} />{c?.name}</span>
                            {m.due_at && <span className={overdue ? "text-rose-300" : ""}>due {new Date(m.due_at).toLocaleDateString()}</span>}<span>{timeAgo(m.updated_at)}</span>{m.status === "assumption" && <span className="text-amber-300">unconfirmed</span>}</div>
                        </button>
                        {m.task_status !== "done" && (
                          <select className="input !w-auto !py-1 !text-[12px]" value={m.task_status || "open"} onChange={(e) => setStatus(m, e.target.value)}>
                            <option value="open">open</option><option value="in_progress">in progress</option><option value="done">done</option>
                          </select>
                        )}
                        <Importance value={m.importance} />
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
