"use client";

import { useEffect, useState } from "react";
import { KeyRound, Plus, Trash2, Copy, CheckCircle2, CircleDashed, Plug, PlayCircle, FileDown, Eye } from "lucide-react";
import { api, download, fmtDate, qs, timeAgo } from "../api";
import { useStore } from "../store";
import { Modal, Spinner, ViewHeader } from "../ui";
import { Markdown } from "../Markdown";

interface Token { id: string; name: string; prefix: string; scopes: string[]; last_used_at: string | null; last_used_via: string | null; created_at: string; revoked_at: string | null }

function CodeBlock({ code }: { code: string }) {
  const s = useStore();
  return (
    <div className="relative group">
      <pre className="glass-soft rounded-xl p-3 pr-10 text-[12px] overflow-x-auto scroll-thin whitespace-pre-wrap break-all font-mono text-violet-100/90">{code}</pre>
      <button className="absolute top-2 right-2 btn btn-ghost !p-1.5" onClick={() => { navigator.clipboard.writeText(code); s.toast("Copied"); }} title="Copy"><Copy size={13} /></button>
    </div>
  );
}

export default function IntegrationsView() {
  const s = useStore();
  const [tokens, setTokens] = useState<Token[]>([]);
  const [creating, setCreating] = useState(false);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [testToken, setTestToken] = useState("");
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [origin, setOrigin] = useState("");
  const [preview, setPreview] = useState<{ project: string; q: string; md: string | null; busy: boolean }>({ project: "", q: "", md: null, busy: false });

  const load = () => api<{ tokens: Token[] }>("/api/tokens").then((r) => setTokens(r.tokens)).catch(() => {});
  useEffect(() => { load(); setOrigin(window.location.origin); }, []);

  const active = tokens.filter((t) => !t.revoked_at);
  const mcpVerified = active.find((t) => t.last_used_via === "mcp");
  const apiVerified = active.find((t) => t.last_used_via && t.last_used_via !== "mcp");
  const tok = newToken || testToken || "<YOUR_TOKEN>";
  const isLocal = /localhost|127\.0\.0\.1/.test(origin);

  const revoke = async (t: Token) => {
    if (!confirm(`Revoke “${t.name}”? Anything using it will lose access immediately.`)) return;
    await api(`/api/tokens/${t.id}`, { method: "DELETE" });
    load();
  };

  const runTest = async () => {
    const token = newToken || testToken;
    if (!token) return;
    setTesting(true); setTest(null);
    try {
      const call = async (body: unknown) => {
        const r = await fetch("/api/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
        const data = await r.json();
        if (!r.ok || data.error) throw new Error(data.error?.message || `HTTP ${r.status}`);
        return data.result;
      };
      const init = await call({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "memory-universe-selftest", version: "1" } } });
      const list = await call({ jsonrpc: "2.0", id: 2, method: "tools/list" });
      const ctx = await call({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_context", arguments: { query: "test", max_chars: 1500 } } });
      setTest({ ok: true, text: `MCP server responded: ${init.serverInfo.name} (protocol ${init.protocolVersion}). Tools: ${list.tools.map((t: { name: string }) => t.name).join(", ")}. get_context returned ${String(ctx.content?.[0]?.text || "").length} chars.` });
      load();
    } catch (e) {
      setTest({ ok: false, text: (e as Error).message });
    } finally { setTesting(false); }
  };

  const runPreview = async () => {
    setPreview((p) => ({ ...p, busy: true }));
    try {
      const md = await api<string>(`/api/v1/context${qs({ project: preview.project, q: preview.q })}`);
      setPreview((p) => ({ ...p, md, busy: false }));
    } catch (e) { s.toast((e as Error).message, "error"); setPreview((p) => ({ ...p, busy: false })); }
  };

  const mcpCmd = `claude mcp add --transport http memory-universe ${origin}/api/mcp --header "Authorization: Bearer ${tok}"`;
  const hookScript = `#!/usr/bin/env bash
# .claude/hooks/memory-context.sh — prints relevant memories at session start
# Needs: MEMORY_UNIVERSE_TOKEN env var (read-only token is enough)
PROJECT="$(basename "$CLAUDE_PROJECT_DIR")"
curl -sf -H "Authorization: Bearer $MEMORY_UNIVERSE_TOKEN" \\
  "${origin}/api/v1/context?project=$PROJECT&max_chars=8000" || echo "(Memory Universe unreachable)"`;
  const hookSettings = `{
  "hooks": {
    "SessionStart": [
      { "hooks": [ { "type": "command", "command": "bash .claude/hooks/memory-context.sh" } ] }
    ]
  }
}`;
  const decisionCurl = `curl -X POST ${origin}/api/v1/decisions \\
  -H "Authorization: Bearer ${tok}" -H "content-type: application/json" \\
  -d '{"title":"Use Postgres","decision":"Chose Postgres for the hub","rationale":"Reliable, free tier","project":"Vinted Hub"}'`;

  return (
    <div className="space-y-6">
      <ViewHeader title="Integrations" subtitle="Connect Claude Code (and other tools) to your memory — securely, with revocable tokens." />

      <section className="grid sm:grid-cols-3 gap-3">
        <Status ok={!!mcpVerified} title="Claude via MCP" detail={mcpVerified ? `Last call ${timeAgo(mcpVerified.last_used_at!)} with “${mcpVerified.name}”` : "Not verified yet — no MCP call received"} />
        <Status ok={!!apiVerified} title="REST API / hooks" detail={apiVerified ? `Last call ${timeAgo(apiVerified.last_used_at!)} (${apiVerified.last_used_via})` : "No API call received yet"} />
        <Status ok={s.me.features.ai} title="Server AI" detail={s.me.features.ai ? `${s.me.features.aiModel}` : "ANTHROPIC_API_KEY not set"} />
      </section>
      {isLocal && <div className="glass rounded-xl p-3 text-[12.5px] text-amber-200/90">You are on a local URL. Claude Code on other machines can only connect after the app is deployed (e.g. to Vercel) — the commands below then use your public URL automatically.</div>}

      <section className="glass rounded-2xl p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold flex items-center gap-2"><KeyRound size={16} className="text-violet-300" /> API tokens</h2>
          <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={14} /> New token</button>
        </div>
        {newToken && (
          <div className="glass-soft rounded-xl p-3 mb-3 border !border-emerald-400/30">
            <div className="text-[12.5px] text-emerald-200 mb-2">Copy this token now — it is shown only once (only a hash is stored).</div>
            <CodeBlock code={newToken} />
          </div>
        )}
        <div className="divide-y divide-white/5">
          {tokens.length === 0 && <div className="text-[13px] text-dim py-2">No tokens yet. Create one for Claude Code.</div>}
          {tokens.map((t) => (
            <div key={t.id} className={`flex items-center gap-3 py-2.5 text-[13px] ${t.revoked_at ? "opacity-40" : ""}`}>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2"><span className="font-medium">{t.name}</span><code className="text-[11px] text-faint">{t.prefix}…</code>{t.scopes.map((sc) => <span key={sc} className="chip !text-[10.5px]">{sc}</span>)}</div>
                <div className="text-[11px] text-faint">{t.revoked_at ? `revoked ${fmtDate(t.revoked_at)}` : t.last_used_at ? `last used ${timeAgo(t.last_used_at)} via ${t.last_used_via}` : "never used"} · created {fmtDate(t.created_at)}</div>
              </div>
              {!t.revoked_at && <button className="btn btn-ghost btn-danger !p-1.5" onClick={() => revoke(t)} title="Revoke"><Trash2 size={14} /></button>}
            </div>
          ))}
        </div>
      </section>

      <section className="glass rounded-2xl p-5 space-y-3">
        <h2 className="font-semibold flex items-center gap-2"><Plug size={16} className="text-violet-300" /> Connect Claude chat (claude.ai — works on Chromebook)</h2>
        <ol className="text-[13px] text-dim list-decimal pl-5 space-y-1">
          <li>Create a new token above (allow writing). The connector link appears below right after creation.</li>
          <li>On claude.ai open <b>Settings → Connectors → Add custom connector</b>.</li>
          <li>Name: <code>Memory Universe</code>, URL: the link below. Leave OAuth fields empty → <b>Add</b>.</li>
          <li>In a chat, enable the connector (tools menu) and ask e.g. “What do you know about my Vinted Hub?”.</li>
        </ol>
        {newToken ? <CodeBlock code={`${origin}/api/mcp/${newToken}`} /> : <p className="text-[12px] text-amber-200/90">The link contains the token and is shown only once, right after creating a token.</p>}
        <p className="text-[11.5px] text-faint">Treat this link like a password: anyone with it can read and add memories. Revoke the token to disable the link instantly.</p>
      </section>

      <section className="glass rounded-2xl p-5 space-y-3">
        <h2 className="font-semibold flex items-center gap-2"><Plug size={16} className="text-violet-300" /> 1. Connect Claude Code (MCP)</h2>
        <p className="text-[13px] text-dim">Run once on the machine where Claude Code runs (or add to a project’s <code>.mcp.json</code>). Claude gets tools: <code>get_context</code>, <code>search_memories</code>, <code>get_memory</code>, <code>list_projects</code>, and with a write token <code>create_memory</code>, <code>record_decision</code>, <code>update_memory</code>. Changes to important memories are queued in your Review inbox.</p>
        <CodeBlock code={mcpCmd} />
        <div className="flex flex-wrap gap-2 items-center">
          {!newToken && <input className="input !w-72 !py-1.5" type="password" placeholder="Paste a token to test" value={testToken} onChange={(e) => setTestToken(e.target.value)} />}
          <button className="btn" onClick={runTest} disabled={testing || !(newToken || testToken)}>{testing ? <Spinner size={14} /> : <PlayCircle size={14} />} Test MCP connection</button>
        </div>
        {test && <div className={`text-[12.5px] ${test.ok ? "text-emerald-300" : "text-rose-300"}`}>{test.ok ? "✓ " : "✗ "}{test.text}</div>}
        <p className="text-[11.5px] text-faint">The test proves the server works with your token. “Claude via MCP” above turns green only after a real MCP call arrives.</p>
      </section>

      <section className="glass rounded-2xl p-5 space-y-3">
        <h2 className="font-semibold">2. Context before work, decisions after</h2>
        <p className="text-[13px] text-dim">Add this to your project’s <code>CLAUDE.md</code> so Claude uses the memory automatically:</p>
        <CodeBlock code={`## Memory\n- Before starting work: call memory-universe get_context with the project name and the task.\n- After finishing: call record_decision for each important decision; create_memory for new durable facts.\n- Never invent personal information.`} />
        <p className="text-[13px] text-dim">Optional automatic sync via a SessionStart hook (Claude Code runs it and adds the output to context):</p>
        <CodeBlock code={hookScript} />
        <CodeBlock code={hookSettings} />
        <p className="text-[13px] text-dim">Record a decision from any script:</p>
        <CodeBlock code={decisionCurl} />
      </section>

      <section className="glass rounded-2xl p-5 space-y-3">
        <h2 className="font-semibold flex items-center gap-2"><FileDown size={16} className="text-violet-300" /> 3. Generated files</h2>
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={() => download("/api/export?format=claude-md")}>CLAUDE.md</button>
          <button className="btn" onClick={() => download("/api/export?format=memory-md")}>MEMORY.md</button>
          <button className="btn" onClick={() => download("/api/export?format=json")}>Structured JSON</button>
          <button className="btn" onClick={() => s.setView("projects")}>Project files →</button>
        </div>
        <p className="text-[12px] text-faint">Always fresh via API: <code>GET {origin}/api/v1/claude-md</code> with a bearer token.</p>
      </section>

      <section className="glass rounded-2xl p-5 space-y-3">
        <h2 className="font-semibold flex items-center gap-2"><Eye size={16} className="text-violet-300" /> Preview what Claude receives</h2>
        <div className="grid sm:grid-cols-[1fr_2fr_auto] gap-2">
          <input className="input" placeholder="Project (optional)" value={preview.project} onChange={(e) => setPreview({ ...preview, project: e.target.value })} />
          <input className="input" placeholder="Task, e.g. “add profit chart to dashboard”" value={preview.q} onChange={(e) => setPreview({ ...preview, q: e.target.value })} />
          <button className="btn btn-primary" onClick={runPreview} disabled={preview.busy}>{preview.busy ? <Spinner size={14} /> : "Get context"}</button>
        </div>
        {preview.md && <div className="glass-soft rounded-xl p-4 max-h-96 overflow-y-auto scroll-thin"><Markdown text={preview.md} className="text-[12.5px]" /></div>}
      </section>

      {creating && <CreateToken onClose={() => setCreating(false)} onCreated={(t) => { setNewToken(t); setCreating(false); load(); }} />}
    </div>
  );
}

function Status({ ok, title, detail }: { ok: boolean; title: string; detail: string }) {
  return (
    <div className="glass rounded-2xl p-4 flex gap-3">
      {ok ? <CheckCircle2 size={18} className="text-emerald-300 shrink-0" /> : <CircleDashed size={18} className="text-faint shrink-0" />}
      <div><div className="text-[13.5px] font-medium">{title}</div><div className="text-[12px] text-dim">{detail}</div></div>
    </div>
  );
}

function CreateToken({ onClose, onCreated }: { onClose: () => void; onCreated: (t: string) => void }) {
  const s = useStore();
  const [name, setName] = useState("Claude Code");
  const [write, setWrite] = useState(true);
  const [busy, setBusy] = useState(false);
  const create = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { const r = await api<{ token: string }>("/api/tokens", { body: { name, scopes: write ? ["read", "write"] : ["read"] } }); onCreated(r.token); }
    catch (e) { s.toast((e as Error).message, "error"); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="New API token">
      <form onSubmit={create} className="space-y-4">
        <label className="block"><span className="text-[12px] text-dim">Name</span><input className="input mt-1" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} /></label>
        <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={write} onChange={(e) => setWrite(e.target.checked)} /> Allow writing (create memories, record decisions, propose updates)</label>
        <p className="text-[12px] text-faint">Tokens can never delete memories, manage tokens or change account settings.</p>
        <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}>Create</button></div>
      </form>
    </Modal>
  );
}
