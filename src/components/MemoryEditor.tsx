"use client";

import { useEffect, useMemo, useState } from "react";
import { Wand2 } from "lucide-react";
import { api } from "./api";
import { useStore } from "./store";
import { Importance, Modal, Spinner } from "./ui";
import { MEMORY_KINDS, MEMORY_STATUSES, TASK_STATUSES, type Memory } from "@/lib/types";

export default function MemoryEditor() {
  const s = useStore();
  const editing = s.editor?.memory ?? null;
  const d = s.editor?.defaults ?? {};
  const [title, setTitle] = useState(editing?.title ?? d.title ?? "");
  const [content, setContent] = useState(editing?.content ?? d.content ?? "");
  const [categoryId, setCategoryId] = useState<string>(editing?.category_id ?? d.category_id ?? "");
  const [kind, setKind] = useState<string>(editing?.kind ?? d.kind ?? "note");
  const [status, setStatus] = useState<string>(editing?.status ?? d.status ?? "confirmed");
  const [importance, setImportance] = useState(editing?.importance ?? d.importance ?? 3);
  const [tags, setTags] = useState((editing?.tags ?? d.tags ?? []).join(", "));
  const [projectId, setProjectId] = useState<string>(editing?.project_id ?? d.project_id ?? "");
  const [taskStatus, setTaskStatus] = useState<string>(editing?.task_status ?? d.task_status ?? "open");
  const [due, setDue] = useState(editing?.due_at ? editing.due_at.slice(0, 10) : "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const projects = useMemo(() => s.graph.nodes.filter((n) => n.kind === "project" && n.id !== editing?.id), [s.graph.nodes, editing?.id]);
  const isTaskish = kind === "task" || kind === "goal" || kind === "project";

  // Draft autosave for new memories (per browser) so nothing typed gets lost
  const draftKey = editing ? null : "mu:draft";
  useEffect(() => {
    if (!draftKey || d.title || d.content) return;
    try { const dr = JSON.parse(localStorage.getItem(draftKey) || "null"); if (dr?.title || dr?.content) { setTitle(dr.title || ""); setContent(dr.content || ""); } } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!draftKey) return;
    const t = setTimeout(() => { try { localStorage.setItem(draftKey, JSON.stringify({ title, content })); } catch {} }, 400);
    return () => clearTimeout(t);
  }, [title, content, draftKey]);

  const suggest = async () => {
    if (!title.trim()) return;
    setSuggesting(true);
    try {
      const r = await api<{ category_id: string | null; kind: string | null; tags: string[]; via: string }>("/api/ai/classify", { body: { title, content } });
      if (r.category_id) setCategoryId(r.category_id);
      if (r.kind) setKind(r.kind);
      if (r.tags.length && !tags.trim()) setTags(r.tags.join(", "));
      s.toast(r.via === "ai" ? "AI suggested category & tags" : "Category suggested by rules (AI not configured)", "info");
    } catch (e) { s.toast((e as Error).message, "error"); }
    finally { setSuggesting(false); }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    const body = {
      title: title.trim(), content, category_id: categoryId || null, kind, status, importance,
      tags: tags.split(",").map((t) => t.trim()).filter(Boolean), project_id: projectId || null,
      task_status: isTaskish ? taskStatus : null, due_at: due ? new Date(due + "T12:00:00Z").toISOString() : null,
    };
    try {
      if (editing) {
        await api(`/api/memories/${editing.id}`, { method: "PATCH", body: { ...body, change_note: note || undefined, expected_version: editing.version } });
        s.toast("Saved — previous version kept in history");
        s.closeEditor();
        await s.refresh();
        s.select(editing.id);
      } else {
        const r = await api<{ memory: Memory; duplicates: { title: string }[] }>("/api/memories", { body });
        try { localStorage.removeItem("mu:draft"); } catch {}
        s.toast(r.duplicates.length ? `Created. Possible duplicate of “${r.duplicates[0].title}” — check Review inbox.` : "New star created ✦", r.duplicates.length ? "info" : "ok");
        s.closeEditor();
        await s.refresh();
        s.refreshPending();
        s.focus(r.memory.id);
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={s.closeEditor} title={editing ? "Edit memory" : "New memory"} wide>
      <form onSubmit={save} className="space-y-4">
        <input className="input !text-[16px] !py-2.5 font-medium" placeholder="Title — e.g. “Pricing rule: cost × 3”" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={300} autoFocus />
        <textarea className="input min-h-[160px] leading-relaxed scroll-thin" placeholder="Write the memory. Markdown supported (lists, **bold**)." value={content} onChange={(e) => setContent(e.target.value)} />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="block"><span className="text-[12px] text-dim">Category</span>
            <div className="flex gap-1 mt-1">
              <select className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Auto-detect</option>
                {s.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <button type="button" className="btn !px-2" onClick={suggest} disabled={suggesting || !title.trim()} title="Suggest category & tags">{suggesting ? <Spinner size={14} /> : <Wand2 size={14} />}</button>
            </div>
          </label>
          <label className="block"><span className="text-[12px] text-dim">Type</span>
            <select className="input mt-1 capitalize" value={kind} onChange={(e) => setKind(e.target.value)}>
              {MEMORY_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </label>
          <label className="block"><span className="text-[12px] text-dim">Status</span>
            <select className="input mt-1" value={status} onChange={(e) => setStatus(e.target.value)}>
              {MEMORY_STATUSES.map((k) => <option key={k} value={k}>{k === "confirmed" ? "confirmed fact" : k}</option>)}
            </select>
          </label>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <label className="block sm:col-span-2"><span className="text-[12px] text-dim">Tags (comma separated)</span>
            <input className="input mt-1" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="vinted, pricing" /></label>
          <div><span className="text-[12px] text-dim block mb-2.5">Importance</span><Importance value={importance} onChange={setImportance} /></div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="block"><span className="text-[12px] text-dim">Project</span>
            <select className="input mt-1" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">None</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
          </label>
          {isTaskish && (
            <>
              <label className="block"><span className="text-[12px] text-dim">Progress</span>
                <select className="input mt-1" value={taskStatus} onChange={(e) => setTaskStatus(e.target.value)}>
                  {TASK_STATUSES.map((k) => <option key={k} value={k}>{k.replace("_", " ")}</option>)}
                </select>
              </label>
              <label className="block"><span className="text-[12px] text-dim">Due date</span>
                <input type="date" className="input mt-1" value={due} onChange={(e) => setDue(e.target.value)} /></label>
            </>
          )}
        </div>
        {editing && (
          <label className="block"><span className="text-[12px] text-dim">Change note (saved in revision history)</span>
            <input className="input mt-1" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why did this change?" maxLength={500} /></label>
        )}
        {err && <div className="text-rose-300 text-[13px]">{err}</div>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn" onClick={s.closeEditor}>Cancel</button>
          <button className="btn btn-primary min-w-24" disabled={busy}>{busy ? <Spinner size={14} /> : editing ? "Save" : "Create star"}</button>
        </div>
      </form>
    </Modal>
  );
}
