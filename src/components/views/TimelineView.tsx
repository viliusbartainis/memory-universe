"use client";

import { useEffect, useState } from "react";
import { api } from "../api";
import { useStore } from "../store";
import { CategoryDot, Empty, Spinner, ViewHeader } from "../ui";

interface Ev { memory_id: string; version: number; changed_by: string; change_note: string | null; created_at: string; title: string; category_id: string | null; kind: string; status: string }

export default function TimelineView() {
  const s = useStore();
  const [events, setEvents] = useState<Ev[]>([]);
  const [busy, setBusy] = useState(true);
  const [more, setMore] = useState(true);

  const load = (before?: string) => {
    setBusy(true);
    api<{ events: Ev[] }>(`/api/timeline${before ? `?before=${encodeURIComponent(before)}` : ""}`)
      .then((r) => { setEvents((e) => (before ? [...e, ...r.events] : r.events)); setMore(r.events.length === 150); })
      .catch(() => {}).finally(() => setBusy(false));
  };
  useEffect(() => load(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const byDay = new Map<string, Ev[]>();
  for (const e of events) {
    const d = new Date(e.created_at).toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d)!.push(e);
  }

  return (
    <div>
      <ViewHeader title="Timeline" subtitle="How your knowledge evolved — every creation and change." />
      {!busy && events.length === 0 && <Empty title="Nothing yet">Memories you create or update will appear here.</Empty>}
      <div className="relative">
        <div className="absolute left-[7px] top-2 bottom-2 w-px bg-gradient-to-b from-violet-400/40 via-blue-400/20 to-transparent" />
        {[...byDay.entries()].map(([day, evs]) => (
          <section key={day} className="mb-6">
            <h2 className="pl-7 text-[12px] uppercase tracking-wider text-faint mb-2">{day}</h2>
            <div className="space-y-1.5">
              {evs.map((e) => {
                const c = e.category_id ? s.catById.get(e.category_id) : undefined;
                return (
                  <button key={e.memory_id + e.version} onClick={() => s.select(e.memory_id)} className="w-full text-left flex items-start gap-3 group">
                    <span className="mt-2.5 relative z-10"><CategoryDot color={c?.color} size={15} /></span>
                    <div className="glass rounded-xl px-3.5 py-2.5 flex-1 group-hover:border-violet-400/30 transition min-w-0">
                      <div className="flex items-center gap-2 text-[13px] flex-wrap">
                        <span className="text-faint text-[11px] w-11">{new Date(e.created_at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</span>
                        <span className={`chip !text-[10.5px] ${e.version === 1 ? "!text-emerald-300" : "!text-sky-300"}`}>{e.version === 1 ? "created" : `updated v${e.version}`}</span>
                        <span className="truncate font-medium">{e.title}</span>
                        {e.changed_by !== "user" && <span className="chip !text-[10.5px]">via {e.changed_by}</span>}
                      </div>
                      {e.change_note && e.version > 1 && <div className="text-[12px] text-dim mt-1 pl-[3.4rem]">{e.change_note}</div>}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      {busy && <div className="flex justify-center py-6"><Spinner /></div>}
      {!busy && more && events.length > 0 && <div className="flex justify-center"><button className="btn" onClick={() => load(events[events.length - 1].created_at)}>Load older</button></div>}
    </div>
  );
}
