"use client";

import { useState } from "react";
import { api } from "./api";
import { Spinner } from "./ui";

export default function AuthScreen({ info, onDone }: { info: { needsSetup: boolean; signupOpen: boolean; setupTokenRequired: boolean }; onDone: () => void }) {
  const [mode, setMode] = useState<"login" | "setup">(info.needsSetup ? "setup" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      if (mode === "setup") await api("/api/auth/setup", { body: { email, password, name: name || undefined, setupToken: setupToken || undefined } });
      else await api("/api/auth/login", { body: { email, password } });
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative min-h-dvh space-bg flex items-center justify-center p-4 overflow-hidden">
      <div className="absolute w-[520px] h-[520px] rounded-full bg-violet-600/20 blur-[120px] -top-40 -right-20 pointer-events-none" />
      <div className="absolute w-[420px] h-[420px] rounded-full bg-pink-500/10 blur-[120px] bottom-0 -left-20 pointer-events-none" />
      <form onSubmit={submit} className="glass relative rounded-3xl p-7 sm:p-9 w-full max-w-sm fade-up">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-full bg-[radial-gradient(circle,#fff_0%,#c4b5fd_30%,#7c3aed_65%,transparent_72%)] shadow-[0_0_30px_#8b5cf6]" />
          <div>
            <div className="font-semibold tracking-tight text-lg">Memory Universe</div>
            <div className="text-dim text-xs">{mode === "setup" ? "Create your private universe" : "Welcome back"}</div>
          </div>
        </div>
        {mode === "setup" && (
          <label className="block mb-3"><span className="text-xs text-dim">Name (optional)</span>
            <input className="input mt-1" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
        )}
        <label className="block mb-3"><span className="text-xs text-dim">Email</span>
          <input className="input mt-1" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
        <label className="block mb-3"><span className="text-xs text-dim">Password {mode === "setup" && "(min 10 characters)"}</span>
          <input className="input mt-1" type="password" required minLength={mode === "setup" ? 10 : 1} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "setup" ? "new-password" : "current-password"} /></label>
        {mode === "setup" && info.setupTokenRequired && (
          <label className="block mb-3"><span className="text-xs text-dim">Setup token (SETUP_TOKEN from server config)</span>
            <input className="input mt-1" type="password" required value={setupToken} onChange={(e) => setSetupToken(e.target.value)} /></label>
        )}
        {err && <div className="text-rose-300 text-[13px] mb-3">{err}</div>}
        <button className="btn btn-primary w-full !py-2.5 mt-1" disabled={busy}>{busy ? <Spinner /> : mode === "setup" ? "Create universe" : "Enter"}</button>
        {info.signupOpen && !info.needsSetup && (
          <button type="button" className="text-xs text-dim hover:text-ink mt-4 w-full" onClick={() => setMode(mode === "login" ? "setup" : "login")}>
            {mode === "login" ? "Create an account" : "I already have an account"}
          </button>
        )}
        <p className="text-[11px] text-faint mt-5 leading-relaxed">Your memories are stored in your own database. Only you can access them after signing in.</p>
      </form>
    </div>
  );
}
