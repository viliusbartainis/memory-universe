"use client";

import { useEffect, useState } from "react";
import {
  Sparkles, MessageSquare, Library, FolderKanban, Target, CheckSquare, BookOpen, Clock,
  ArrowDownUp, Plug, Settings, ChevronsLeft, ChevronsRight, Search, Plus, Inbox, LogOut, Menu, X,
} from "lucide-react";
import { useStore, type View } from "./store";
import { api } from "./api";

const ITEMS: { view: View; label: string; icon: typeof Sparkles }[] = [
  { view: "universe", label: "Memory Universe", icon: Sparkles },
  { view: "chat", label: "AI Chat", icon: MessageSquare },
  { view: "memories", label: "All Memories", icon: Library },
  { view: "projects", label: "Projects", icon: FolderKanban },
  { view: "goals", label: "Goals", icon: Target },
  { view: "tasks", label: "Tasks", icon: CheckSquare },
  { view: "library", label: "Knowledge Library", icon: BookOpen },
  { view: "timeline", label: "Timeline", icon: Clock },
  { view: "import", label: "Import & Export", icon: ArrowDownUp },
  { view: "integrations", label: "Integrations", icon: Plug },
  { view: "settings", label: "Settings", icon: Settings },
];

export default function Sidebar() {
  const { view, setView, setPaletteOpen, openEditor, pending, graph, me } = useStore();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  useEffect(() => {
    try { setCollapsed(localStorage.getItem("mu:sidebar") === "1"); } catch {}
  }, []);
  const toggle = () => {
    setCollapsed((c) => { try { localStorage.setItem("mu:sidebar", c ? "0" : "1"); } catch {} return !c; });
  };
  const go = (v: View) => { setView(v); setMobileOpen(false); };
  const logout = async () => { await api("/api/auth/logout", { method: "POST" }); location.reload(); };

  const body = (wide: boolean) => (
    <>
      <div className={`flex items-center ${wide ? "justify-between px-4" : "justify-center"} h-14 shrink-0`}>
        <button onClick={() => go("universe")} className="flex items-center gap-2.5 min-w-0" title="Memory Universe">
          <span className="w-6 h-6 rounded-full shrink-0 bg-[radial-gradient(circle,#fff_0%,#c4b5fd_30%,#7c3aed_65%,transparent_72%)] shadow-[0_0_16px_#8b5cf6]" />
          {wide && <span className="font-semibold tracking-tight truncate">Memory Universe</span>}
        </button>
      </div>
      <div className={`flex ${wide ? "gap-2 px-3" : "flex-col gap-1.5 px-2"} mb-3`}>
        <button className={`btn ${wide ? "flex-1 justify-start !text-dim" : "!p-2"}`} onClick={() => { setPaletteOpen(true); setMobileOpen(false); }} title="Search (Ctrl+K)">
          <Search size={15} />{wide && <><span>Search</span><span className="kbd ml-auto">Ctrl K</span></>}
        </button>
        <button className="btn btn-primary !p-2" onClick={() => { openEditor({ memory: null }); setMobileOpen(false); }} title="New memory"><Plus size={16} /></button>
      </div>
      <nav className="flex-1 overflow-y-auto scroll-thin px-2 space-y-0.5">
        {ITEMS.map(({ view: v, label, icon: Icon }) => {
          const active = view === v;
          return (
            <button key={v} onClick={() => go(v)} title={label}
              className={`w-full flex items-center gap-3 rounded-lg ${wide ? "px-3" : "justify-center"} py-2 text-[13px] transition
                ${active ? "bg-violet-500/15 text-white shadow-[inset_0_0_0_1px_rgba(167,139,250,0.25)]" : "text-dim hover:text-ink hover:bg-white/5"}`}>
              <Icon size={16} className={active ? "text-violet-300" : ""} />
              {wide && <span className="truncate">{label}</span>}
            </button>
          );
        })}
        <button onClick={() => go("review")} title="Review inbox"
          className={`w-full flex items-center gap-3 rounded-lg ${wide ? "px-3" : "justify-center"} py-2 text-[13px] transition mt-2
            ${view === "review" ? "bg-violet-500/15 text-white" : "text-dim hover:text-ink hover:bg-white/5"}`}>
          <span className="relative"><Inbox size={16} />{pending > 0 && !wide && <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-pink-400" />}</span>
          {wide && <><span>Review inbox</span>{pending > 0 && <span className="ml-auto chip !text-pink-200 !border-pink-400/30 !bg-pink-400/10">{pending}</span>}</>}
        </button>
      </nav>
      <div className={`shrink-0 border-t border-white/5 p-2 ${wide ? "flex items-center gap-2" : "flex flex-col items-center gap-1"}`}>
        {wide && <div className="min-w-0 flex-1 px-2"><div className="text-[12px] truncate">{me.user.name || me.user.email}</div><div className="text-[11px] text-faint">{graph.nodes.length} stars · {graph.links.length} links</div></div>}
        <button className="btn btn-ghost !p-2" onClick={logout} title="Log out"><LogOut size={15} /></button>
      </div>
    </>
  );

  return (
    <>
      <button className="md:hidden fixed top-3 left-3 z-40 btn glass !p-2" onClick={() => setMobileOpen(true)} aria-label="Menu"><Menu size={18} /></button>
      <aside className={`hidden md:flex flex-col h-full glass !rounded-none !border-y-0 !border-l-0 relative z-30 transition-[width] duration-200 ${collapsed ? "w-[60px]" : "w-[236px]"}`}>
        {body(!collapsed)}
        <button onClick={toggle} className="absolute -right-3 top-16 w-6 h-6 rounded-full glass flex items-center justify-center text-dim hover:text-ink" title={collapsed ? "Expand" : "Collapse"}>
          {collapsed ? <ChevronsRight size={13} /> : <ChevronsLeft size={13} />}
        </button>
      </aside>
      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-50 bg-black/60" onClick={() => setMobileOpen(false)}>
          <aside className="glass slide-in h-full w-[260px] flex flex-col !rounded-none" onClick={(e) => e.stopPropagation()}>
            <button className="absolute top-3 right-3 btn btn-ghost !p-1.5" onClick={() => setMobileOpen(false)}><X size={16} /></button>
            {body(true)}
          </aside>
        </div>
      )}
    </>
  );
}
