"use client";

import { useMemo } from "react";
import { FolderKanban, Plus, FileDown, Copy } from "lucide-react";
import { api, download, timeAgo } from "../api";
import { useStore } from "../store";
import { CategoryDot, Empty, Importance, ViewHeader } from "../ui";

export default function ProjectsView() {
  const s = useStore();
  const projects = useMemo(() => s.graph.nodes.filter((n) => n.kind === "project" && n.status !== "archived"), [s.graph.nodes]);
  const counts = useMemo(() => {
    const m = new Map<string, { total: number; open: number; done: number; decisions: number }>();
    for (const n of s.graph.nodes) if (n.project_id) {
      const c = m.get(n.project_id) || { total: 0, open: 0, done: 0, decisions: 0 };
      c.total++;
      if (n.kind === "task") { if (n.task_status === "done") c.done++; else c.open++; }
      if (n.kind === "decision") c.decisions++;
      m.set(n.project_id, c);
    }
    return m;
  }, [s.graph.nodes]);

  const copyContext = async (id: string) => {
    try {
      const md = await api<string>(`/api/export?format=project&id=${id}`);
      await navigator.clipboard.writeText(md);
      s.toast("Project context copied — paste it into Claude");
    } catch (e) { s.toast((e as Error).message, "error"); }
  };

  return (
    <div>
      <ViewHeader title="Projects" subtitle="Each project is a star; memories attached to it orbit around it."
        actions={<button className="btn btn-primary" onClick={() => s.openEditor({ memory: null, defaults: { kind: "project", category_id: s.categories.find((c) => c.slug === "projects")?.id ?? null, importance: 4 } })}><Plus size={15} /> New project</button>} />
      {projects.length === 0 ? <Empty icon={<FolderKanban size={28} />} title="No projects yet">Create a project (e.g. “Vinted Hub”), then attach tasks, decisions and notes to it.</Empty> : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {projects.map((p) => {
            const c = counts.get(p.id) || { total: 0, open: 0, done: 0, decisions: 0 };
            const cat = p.category_id ? s.catById.get(p.category_id) : undefined;
            const pct = c.open + c.done ? Math.round((c.done / (c.open + c.done)) * 100) : 0;
            return (
              <div key={p.id} className="glass rounded-2xl p-4 flex flex-col gap-3 hover:border-violet-400/30 transition">
                <button className="text-left" onClick={() => s.select(p.id)}>
                  <div className="flex items-center gap-2 text-[12px] text-dim mb-1"><CategoryDot color={cat?.color} size={7} />{cat?.name}<span className="ml-auto">{timeAgo(p.updated_at)}</span></div>
                  <div className="font-semibold text-[15px]">{p.title}</div>
                </button>
                <div className="flex gap-3 text-[12px] text-dim"><span>{c.total} memories</span><span>{c.open} open tasks</span><span>{c.decisions} decisions</span></div>
                <div className="h-1.5 rounded-full bg-white/5 overflow-hidden"><div className="h-full bg-gradient-to-r from-violet-500 to-pink-400" style={{ width: `${pct}%` }} /></div>
                <div className="flex items-center gap-1 mt-auto">
                  <Importance value={p.importance} />
                  <button className="btn btn-ghost !p-1.5 ml-auto" title="Add memory to project" onClick={() => s.openEditor({ memory: null, defaults: { project_id: p.id } })}><Plus size={14} /></button>
                  <button className="btn btn-ghost !p-1.5" title="Copy project context for Claude" onClick={() => copyContext(p.id)}><Copy size={14} /></button>
                  <button className="btn btn-ghost !p-1.5" title="Download project .md" onClick={() => download(`/api/export?format=project&id=${p.id}`)}><FileDown size={14} /></button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
