"use client";

import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { useStore } from "./store";

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`glass glass-solid fade-up w-full ${wide ? "sm:max-w-3xl" : "sm:max-w-xl"} max-h-[92vh] rounded-t-2xl sm:rounded-2xl flex flex-col`} role="dialog" aria-modal="true">
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-white/5">
          <h2 className="text-[15px] font-semibold">{title}</h2>
          <button className="btn btn-ghost !p-1.5" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="overflow-y-auto scroll-thin p-5">{children}</div>
      </div>
    </div>
  );
}

export function Toasts() {
  const { toasts } = useStore();
  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-[90vw]">
      {toasts.map((t) => (
        <div key={t.id} className={`glass fade-up rounded-xl px-4 py-2.5 text-[13px] border ${t.kind === "error" ? "!border-rose-500/40 text-rose-200" : t.kind === "info" ? "text-sky-200" : "text-violet-100"}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function CategoryDot({ color, size = 8 }: { color?: string; size?: number }) {
  return <span className="inline-block rounded-full shrink-0" style={{ width: size, height: size, background: color || "#94a3b8", boxShadow: `0 0 ${size}px ${color || "#94a3b8"}` }} />;
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    confirmed: "text-emerald-300 border-emerald-400/20 bg-emerald-400/5",
    assumption: "text-amber-300 border-amber-400/25 bg-amber-400/5",
    outdated: "text-rose-300 border-rose-400/25 bg-rose-400/5",
    archived: "text-slate-400 border-slate-400/20",
  };
  return <span className={`chip ${map[status] || ""}`}>{status}</span>;
}

export function Importance({ value, onChange }: { value: number; onChange?: (n: number) => void }) {
  return (
    <span className="inline-flex gap-0.5" aria-label={`Importance ${value} of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" disabled={!onChange} onClick={() => onChange?.(n)}
          className={`w-2.5 h-2.5 rounded-full transition ${n <= value ? "bg-violet-300 shadow-[0_0_6px_#a78bfa]" : "bg-white/10"} ${onChange ? "cursor-pointer hover:scale-125" : "cursor-default"}`} />
      ))}
    </span>
  );
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-16 px-6 text-dim">
      {icon && <div className="mb-3 text-violet-300/70">{icon}</div>}
      <div className="text-ink font-medium mb-1">{title}</div>
      <div className="text-[13px] max-w-md">{children}</div>
    </div>
  );
}

export function ViewHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="text-dim text-[13px] mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Spinner({ size = 16 }: { size?: number }) {
  return <span className="inline-block rounded-full border-2 border-violet-300/30 border-t-violet-300 animate-spin" style={{ width: size, height: size }} />;
}
