"use client";

import { useState } from "react";
import { useStore } from "../store";
import { ViewHeader } from "../ui";
import type { UserSettings } from "@/lib/types";

function Row({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3.5">
      <div><div className="text-[14px]">{title}</div>{desc && <div className="text-[12px] text-dim">{desc}</div>}</div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)}
      className={`w-10 h-6 rounded-full relative transition ${on ? "bg-violet-500" : "bg-white/10"}`}>
      <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

export default function SettingsView() {
  const s = useStore();
  const st = s.me.user.settings as UserSettings;
  const set = (p: Partial<UserSettings>) => s.updateSettings(p);
  const [name, setName] = useState(s.me.user.name || "");

  return (
    <div className="max-w-2xl">
      <ViewHeader title="Settings" subtitle="Tuned for Chromebooks and low-memory devices by default." />
      <section className="glass rounded-2xl px-5 divide-y divide-white/5 mb-5">
        <h2 className="pt-4 pb-2 text-[12px] uppercase tracking-wider text-faint">Performance & graphics</h2>
        <Row title="Lightweight mode" desc="Lowest GPU/CPU use: simple glow, fewer background stars, no blur, no animations.">
          <Toggle on={!!st.lightweight} onChange={(v) => set({ lightweight: v })} />
        </Row>
        <Row title="Graphics quality" desc={`Auto picks based on your device. Currently: ${s.settings.resolvedQuality}.`}>
          <select className="input !w-auto" value={st.quality || "auto"} onChange={(e) => set({ quality: e.target.value as UserSettings["quality"] })} disabled={!!st.lightweight}>
            <option value="auto">Auto</option><option value="high">High (bloom)</option><option value="medium">Medium</option><option value="low">Low</option>
          </select>
        </Row>
        <Row title="Animations" desc="Particles on connections, drifting stars, transitions.">
          <Toggle on={st.animations !== false} onChange={(v) => set({ animations: v })} />
        </Row>
        <Row title="Default universe mode" desc="2D is lighter; 3D is the full galaxy.">
          <select className="input !w-auto" value={st.graphMode || "3d"} onChange={(e) => set({ graphMode: e.target.value as "3d" | "2d" })}>
            <option value="3d">3D galaxy</option><option value="2d">2D map</option>
          </select>
        </Row>
        <Row title="Star labels" desc="Show titles for important and selected stars.">
          <Toggle on={st.showLabels !== false} onChange={(v) => set({ showLabels: v })} />
        </Row>
      </section>

      <section className="glass rounded-2xl px-5 divide-y divide-white/5 mb-5">
        <h2 className="pt-4 pb-2 text-[12px] uppercase tracking-wider text-faint">Account</h2>
        <Row title="Email"><span className="text-dim text-[13px]">{s.me.user.email}</span></Row>
        <Row title="Display name">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); s.updateSettings({}); fetch("/api/settings", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) }).then(() => s.toast("Saved")); }}>
            <input className="input !w-44 !py-1.5" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
            <button className="btn">Save</button>
          </form>
        </Row>
      </section>

      <section className="glass rounded-2xl px-5 divide-y divide-white/5">
        <h2 className="pt-4 pb-2 text-[12px] uppercase tracking-wider text-faint">Server features</h2>
        <Row title="AI (chat, extraction, consistency)" desc="Configured with ANTHROPIC_API_KEY on the server. Never exposed to the browser.">
          <span className={`chip ${s.me.features.ai ? "!text-emerald-300" : ""}`}>{s.me.features.ai ? `on · ${s.me.features.aiModel}` : "off"}</span>
        </Row>
        <Row title="Semantic search" desc="Configured with VOYAGE_API_KEY. Otherwise keyword + fuzzy search.">
          <span className={`chip ${s.me.features.semantic ? "!text-emerald-300" : ""}`}>{s.me.features.semantic ? "on" : "off"}</span>
        </Row>
        <Row title="Keyboard shortcuts"><span className="text-[12px] text-dim"><span className="kbd">Ctrl K</span> or <span className="kbd">/</span> search · <span className="kbd">Esc</span> close</span></Row>
      </section>
    </div>
  );
}
