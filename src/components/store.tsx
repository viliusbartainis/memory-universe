"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "./api";
import type { Category, GraphData, Memory, UserSettings } from "@/lib/types";

export type View =
  | "universe" | "chat" | "memories" | "projects" | "goals" | "tasks"
  | "library" | "timeline" | "import" | "integrations" | "settings" | "review";

export interface Me {
  user: { id: string; email: string; name: string | null; settings: UserSettings };
  features: { ai: boolean; aiModel: string | null; semantic: boolean };
}

interface Toast { id: number; text: string; kind: "ok" | "error" | "info" }

export interface EditorState {
  memory?: Memory | null;
  defaults?: Partial<Memory>;
}

interface Store {
  me: Me;
  settings: UserSettings & { resolvedQuality: "high" | "medium" | "low" };
  updateSettings: (s: Partial<UserSettings>) => void;
  categories: Category[];
  catById: Map<string, Category>;
  graph: GraphData;
  graphLoading: boolean;
  refresh: () => Promise<void>;
  view: View;
  setView: (v: View) => void;
  selectedId: string | null;
  select: (id: string | null) => void;
  focus: (id: string) => void;       // navigate to universe and fly to star
  focusTick: number;
  editor: EditorState | null;
  openEditor: (e: EditorState) => void;
  closeEditor: () => void;
  paletteOpen: boolean;
  setPaletteOpen: (b: boolean) => void;
  pending: number;
  refreshPending: () => void;
  toast: (text: string, kind?: Toast["kind"]) => void;
  toasts: Toast[];
  highlightIds: Set<string> | null;   // e.g. search results highlighted in universe
  setHighlightIds: (s: Set<string> | null) => void;
}

const Ctx = createContext<Store | null>(null);

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error("Store missing");
  return s;
}

function detectQuality(): "high" | "medium" | "low" {
  if (typeof navigator === "undefined") return "medium";
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
  const cores = navigator.hardwareConcurrency ?? 4;
  const small = window.innerWidth < 700;
  if (mem <= 4 || cores <= 4 || small) return "low";
  if (mem >= 8 && cores >= 8) return "high";
  return "medium";
}

const LS_KEY = "mu:settings";

export function StoreProvider({ me: initialMe, children }: { me: Me; children: ReactNode }) {
  const [me, setMe] = useState(initialMe);
  const [categories, setCategories] = useState<Category[]>([]);
  const [graph, setGraph] = useState<GraphData>({ nodes: [], links: [] });
  const [graphLoading, setGraphLoading] = useState(true);
  const [view, setViewState] = useState<View>("universe");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [pending, setPending] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [highlightIds, setHighlightIds] = useState<Set<string> | null>(null);
  const [localSettings, setLocalSettings] = useState<UserSettings>(() => {
    try { return JSON.parse(localStorage.getItem(LS_KEY) || "{}"); } catch { return {}; }
  });
  const detected = useRef<"high" | "medium" | "low">("medium");
  useEffect(() => { detected.current = detectQuality(); }, []);

  const settings = useMemo(() => {
    const s: UserSettings = { graphMode: "3d", quality: "auto", animations: true, lightweight: false, showLabels: true, ...me.user.settings, ...localSettings };
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const resolvedQuality = s.lightweight ? "low" : s.quality === "auto" || !s.quality ? (typeof window === "undefined" ? "medium" : detectQuality()) : s.quality;
    return { ...s, animations: s.animations !== false && !reduce && !s.lightweight, resolvedQuality } as Store["settings"];
  }, [me.user.settings, localSettings]);

  const updateSettings = useCallback((s: Partial<UserSettings>) => {
    setLocalSettings((prev) => {
      const next = { ...prev, ...s };
      try { localStorage.setItem(LS_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
    setMe((m) => ({ ...m, user: { ...m.user, settings: { ...m.user.settings, ...s } } }));
    api("/api/settings", { method: "PATCH", body: s }).catch(() => {});
  }, []);

  const toast = useCallback((text: string, kind: Toast["kind"] = "ok") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "error" ? 6000 : 3500);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const g = await api<GraphData & { categories: Category[] }>("/api/graph");
      setGraph({ nodes: g.nodes, links: g.links });
      setCategories(g.categories);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setGraphLoading(false);
    }
  }, [toast]);

  const refreshPending = useCallback(() => {
    api<{ pending: number }>("/api/suggestions?status=pending").then((r) => setPending(r.pending)).catch(() => {});
  }, []);

  useEffect(() => { refresh(); refreshPending(); }, [refresh, refreshPending]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen((o) => !o); }
      else if (e.key === "/" && !/input|textarea|select/i.test((e.target as HTMLElement)?.tagName) && !(e.target as HTMLElement)?.isContentEditable) { e.preventDefault(); setPaletteOpen(true); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const value: Store = {
    me, settings, updateSettings, categories, catById, graph, graphLoading, refresh,
    view, setView: (v) => { setViewState(v); setSelectedId(null); if (v !== "universe") setHighlightIds(null); },
    selectedId, select: setSelectedId,
    focus: (id) => { setViewState("universe"); setSelectedId(id); setFocusTick((t) => t + 1); },
    focusTick,
    editor, openEditor: setEditor, closeEditor: () => setEditor(null),
    paletteOpen, setPaletteOpen,
    pending, refreshPending,
    toast, toasts,
    highlightIds, setHighlightIds,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
