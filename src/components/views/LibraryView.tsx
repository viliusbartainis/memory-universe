"use client";

import { useState } from "react";
import { Plus, Pencil, Trash2, Merge, Check, X } from "lucide-react";
import { api } from "../api";
import { useStore } from "../store";
import { CategoryDot, Modal, ViewHeader } from "../ui";
import MemoriesView from "./MemoriesView";
import type { Category } from "@/lib/types";

const PALETTE = ["#a78bfa", "#c084fc", "#f0abfc", "#f472b6", "#fb7185", "#818cf8", "#60a5fa", "#38bdf8", "#22d3ee", "#2dd4bf", "#34d399", "#fcd34d", "#fde68a", "#e2e8f0", "#64748b"];

export default function LibraryView() {
  const s = useStore();
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<Category | null>(null);
  const [creating, setCreating] = useState(false);
  const [merging, setMerging] = useState(false);

  if (open) {
    const c = s.catById.get(open);
    return (
      <div>
        <button className="btn btn-ghost mb-3 !px-2" onClick={() => setOpen(null)}>← Knowledge Library</button>
        <div className="flex items-center gap-2 mb-1"><CategoryDot color={c?.color} size={10} /><span className="text-dim text-[13px]">{c?.description}</span></div>
        <MemoriesView key={open} preset={{ category: open }} />
      </div>
    );
  }

  return (
    <div>
      <ViewHeader title="Knowledge Library" subtitle="Categories organise your universe into constellations."
        actions={<><button className="btn" onClick={() => setMerging(true)}><Merge size={15} /> Merge</button><button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={15} /> Category</button></>} />
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {s.categories.map((c) => (
          <div key={c.id} className="group glass rounded-2xl p-4 cursor-pointer hover:border-violet-400/30 transition relative overflow-hidden" onClick={() => setOpen(c.id)}>
            <div className="absolute -top-10 -right-10 w-32 h-32 rounded-full blur-3xl opacity-25" style={{ background: c.color }} />
            <div className="flex items-center gap-2 relative"><CategoryDot color={c.color} size={10} /><span className="font-medium">{c.name}</span><span className="ml-auto text-dim text-[12px]">{c.count ?? 0}</span></div>
            <div className="text-[12px] text-dim mt-1 relative line-clamp-1">{c.description || "—"}</div>
            <div className="absolute right-3 bottom-3 flex gap-1 opacity-0 group-hover:opacity-100 transition">
              <button className="btn btn-ghost !p-1.5" title="Rename / recolor" onClick={(e) => { e.stopPropagation(); setEditing(c); }}><Pencil size={13} /></button>
            </div>
          </div>
        ))}
      </div>
      {(creating || editing) && <CategoryForm cat={editing} onClose={() => { setCreating(false); setEditing(null); }} />}
      {merging && <MergeForm onClose={() => setMerging(false)} />}
    </div>
  );
}

function CategoryForm({ cat, onClose }: { cat: Category | null; onClose: () => void }) {
  const s = useStore();
  const [name, setName] = useState(cat?.name || "");
  const [color, setColor] = useState(cat?.color || PALETTE[0]);
  const [description, setDescription] = useState(cat?.description || "");
  const [moveTo, setMoveTo] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      if (cat) await api(`/api/categories/${cat.id}`, { method: "PATCH", body: { name, color, description } });
      else await api("/api/categories", { body: { name, color, description: description || undefined } });
      s.toast(cat ? "Category updated" : "Category created"); await s.refresh(); onClose();
    } catch (e) { s.toast((e as Error).message, "error"); } finally { setBusy(false); }
  };
  const del = async () => {
    if (!cat || !confirm(`Delete “${cat.name}”? Its ${cat.count ?? 0} memories are kept${moveTo ? " and moved" : " (uncategorized)"}.`)) return;
    try { await api(`/api/categories/${cat.id}${moveTo ? `?move_to=${moveTo}` : ""}`, { method: "DELETE" }); s.toast("Category deleted"); await s.refresh(); onClose(); }
    catch (e) { s.toast((e as Error).message, "error"); }
  };
  return (
    <Modal open onClose={onClose} title={cat ? "Edit category" : "New category"}>
      <form onSubmit={save} className="space-y-4">
        <label className="block"><span className="text-[12px] text-dim">Name</span><input className="input mt-1" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoFocus /></label>
        <label className="block"><span className="text-[12px] text-dim">Description</span><input className="input mt-1" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} /></label>
        <div><span className="text-[12px] text-dim">Star colour</span>
          <div className="flex flex-wrap gap-2 mt-2">{PALETTE.map((p) => (
            <button type="button" key={p} onClick={() => setColor(p)} className={`w-7 h-7 rounded-full flex items-center justify-center ${color === p ? "ring-2 ring-white/80" : ""}`} style={{ background: p, boxShadow: `0 0 12px ${p}` }}>{color === p && <Check size={13} className="text-black/70" />}</button>
          ))}</div>
        </div>
        {cat && (
          <div className="glass-soft rounded-xl p-3 space-y-2">
            <div className="text-[12px] text-dim">Delete category — memories are never deleted</div>
            <div className="flex gap-2">
              <select className="input !py-1.5" value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
                <option value="">Leave memories uncategorized</option>
                {s.categories.filter((c) => c.id !== cat.id).map((c) => <option key={c.id} value={c.id}>Move to {c.name}</option>)}
              </select>
              <button type="button" className="btn btn-danger" onClick={del}><Trash2 size={14} /> Delete</button>
            </div>
          </div>
        )}
        <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}>Save</button></div>
      </form>
    </Modal>
  );
}

function MergeForm({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const [sources, setSources] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState("");
  const toggle = (id: string) => setSources((x) => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const merge = async () => {
    if (!target || !sources.size) return;
    try {
      const r = await api<{ moved: number }>("/api/categories/merge", { body: { sources: [...sources], target } });
      s.toast(`Merged — ${r.moved} memories moved`); await s.refresh(); onClose();
    } catch (e) { s.toast((e as Error).message, "error"); }
  };
  return (
    <Modal open onClose={onClose} title="Merge categories">
      <div className="text-[13px] text-dim mb-2">Select categories to merge…</div>
      <div className="grid grid-cols-2 gap-1 mb-4 max-h-64 overflow-y-auto scroll-thin">
        {s.categories.map((c) => (
          <button key={c.id} onClick={() => toggle(c.id)} disabled={c.id === target} className={`flex items-center gap-2 px-2 py-1.5 rounded-lg text-[13px] text-left ${sources.has(c.id) ? "bg-violet-500/20" : "hover:bg-white/5"} disabled:opacity-30`}>
            {sources.has(c.id) ? <Check size={13} /> : <X size={13} className="opacity-0" />}<CategoryDot color={c.color} size={7} /><span className="truncate">{c.name}</span><span className="ml-auto text-faint text-[11px]">{c.count}</span>
          </button>
        ))}
      </div>
      <label className="block mb-4"><span className="text-[12px] text-dim">…into</span>
        <select className="input mt-1" value={target} onChange={(e) => { setTarget(e.target.value); setSources((x) => { const n = new Set(x); n.delete(e.target.value); return n; }); }}>
          <option value="">Choose target category</option>{s.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <div className="flex justify-end gap-2"><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={!target || !sources.size} onClick={merge}>Merge {sources.size || ""}</button></div>
    </Modal>
  );
}
