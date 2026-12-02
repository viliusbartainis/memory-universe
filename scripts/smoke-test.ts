/**
 * End-to-end smoke test against a running instance.
 * Usage: BASE_URL=http://localhost:3000 npm test   (uses a fresh throwaway account if signup is open)
 */
const BASE = process.env.BASE_URL || "http://localhost:3000";
let cookie = "";
let passed = 0;
const failures: string[] = [];

async function call(path: string, opts: { method?: string; body?: unknown; token?: string; origin?: string; raw?: boolean } = {}) {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  else if (cookie) headers.cookie = cookie;
  if (opts.origin) headers.origin = opts.origin;
  const res = await fetch(BASE + path, { method: opts.method || (opts.body !== undefined ? "POST" : "GET"), headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
  const set = res.headers.get("set-cookie");
  if (set && !opts.token) cookie = set.split(";")[0];
  const text = await res.text();
  let data: any = text;
  try { data = JSON.parse(text); } catch {}
  return { status: res.status, data, headers: res.headers };
}

async function check(name: string, fn: () => Promise<void>) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failures.push(`${name}: ${(e as Error).message}`); console.log(`  ✗ ${name}: ${(e as Error).message}`); }
}
function assert(cond: unknown, msg: string): asserts cond { if (!cond) throw new Error(msg); }

async function main() {
  console.log(`Smoke testing ${BASE}`);
  const email = `test-${Date.now()}@example.com`;
  const password = "correct-horse-battery";
  const me0 = await call("/api/auth/me");

  await check("unauthenticated API is rejected", async () => {
    const r = await call("/api/memories");
    assert(r.status === 401, `expected 401, got ${r.status}`);
  });

  await check("account setup/login", async () => {
    const r = await call("/api/auth/setup", { body: { email, password, name: "Tester", setupToken: process.env.SETUP_TOKEN } });
    assert(r.status === 200, `setup failed: ${r.status} ${JSON.stringify(r.data)} (signupOpen=${me0.data.signupOpen})`);
    const me = await call("/api/auth/me");
    assert(me.data.user?.email === email, "me mismatch");
  });

  await check("bad login rejected", async () => {
    const saved = cookie; cookie = "";
    const r = await call("/api/auth/login", { body: { email, password: "wrong-password" } });
    assert(r.status === 401, `expected 401, got ${r.status}`);
    const ok = await call("/api/auth/login", { body: { email, password } });
    assert(ok.status === 200, "login failed");
    if (!cookie) cookie = saved;
  });

  let cats: any[] = [];
  await check("default categories created", async () => {
    const r = await call("/api/categories");
    cats = r.data.categories;
    assert(cats.length === 18, `expected 18, got ${cats.length}`);
    assert(cats.some((c) => c.slug === "vinted-hub"), "Vinted Hub missing");
  });

  let project: any, m1: any, m2: any, m3: any;
  await check("create project + memories, auto-categorise", async () => {
    project = (await call("/api/memories", { body: { title: "Vinted Hub", content: "Dashboard with profits, warehouse and accounting.", kind: "project", importance: 5, tags: ["vinted", "dashboard"] } })).data.memory;
    assert(project?.id, "project not created");
    m1 = (await call("/api/memories", { body: { title: "Pricing rule: cost × 3", content: "Multiply cost (item + shipping) by 3 for Vinted pricing; min 15 EUR profit.", tags: ["vinted", "pricing"], importance: 5, kind: "preference" } })).data.memory;
    m2 = (await call("/api/memories", { body: { title: "Use PostgreSQL for the hub", content: "Decided to store Vinted Hub data in PostgreSQL.", kind: "decision", project_id: project.id, tags: ["vinted"] } })).data.memory;
    m3 = (await call("/api/memories", { body: { title: "Learn chess openings", content: "Study the Italian game", kind: "goal" } })).data.memory;
    const chess = cats.find((c) => c.slug === "chess");
    assert(m3.category_id === chess.id, "chess goal not auto-categorised into Chess");
    assert(m3.task_status === "open", "goal should default to open");
    const dec = cats.find((c) => c.slug === "decisions");
    assert(m2.category_id === dec.id, "decision not auto-categorised");
  });

  await check("auto-linking connects related memories", async () => {
    const d = (await call(`/api/memories/${m2.id}`)).data;
    assert(d.links.some((l: any) => l.other_id === project.id && l.kind === "part_of"), "no part_of link to project");
    const g = (await call("/api/graph")).data;
    const real = g.nodes.filter((n: any) => !n.tags.includes("hub"));
    assert(real.length === 4, `graph nodes ${real.length}`);
    const start = g.nodes.find((n: any) => n.tags.includes("hub:start"));
    assert(start, "Start hub not created for project");
    assert(g.links.some((l: any) => l.source === project.id && l.target === start.id), "project not linked to Start hub");
    const orphans = g.nodes.filter((n: any) => !g.links.some((l: any) => l.source === n.id || l.target === n.id));
    assert(orphans.length === 0, `floating memories: ${orphans.map((o: any) => o.title).join(", ")}`);
    assert(g.links.some((l: any) => [l.source, l.target].includes(m1.id)), "pricing memory not linked to anything");
  });

  await check("search: keyword prefix, fuzzy, filters", async () => {
    const r = (await call("/api/search?q=pric")).data;
    assert(r.results[0]?.id === m1.id, "prefix search failed");
    const f = (await call("/api/search?q=vintd%20hub")).data;
    assert(f.results.some((x: any) => x.id === project.id), "fuzzy search failed");
    const k = (await call(`/api/memories?kind=goal`)).data;
    assert(k.results.length === 1 && k.results[0].id === m3.id, "kind filter failed");
    const imp = (await call(`/api/memories?minImportance=5`)).data;
    assert(imp.results.filter((x: any) => !x.tags.includes("hub")).length === 2, `importance filter: ${imp.results.length}`);
    const pre = (await call(`/api/memories/${m3.id}`)).data.memory;
    await call(`/api/memories/${m3.id}`, { method: "PATCH", body: { content: "Study the Italian game daily" } });
    const post = (await call(`/api/memories/${m3.id}`)).data.memory;
    assert(post.kind === pre.kind && post.importance === pre.importance && post.status === pre.status && post.tags.join() === pre.tags.join(), "partial update reset other fields");
    await call(`/api/memories/${m3.id}`, { method: "PATCH", body: { content: pre.content } });
  });

  await check("update keeps revision history + restore", async () => {
    const u = await call(`/api/memories/${m1.id}`, { method: "PATCH", body: { content: "Cost × 3, at least 15 EUR profit per item.", change_note: "clarified", expected_version: 1 } });
    assert(u.data.memory.version === 2, "version not bumped");
    const stale = await call(`/api/memories/${m1.id}`, { method: "PATCH", body: { content: "x", expected_version: 1 } });
    assert(stale.status === 409, `expected conflict, got ${stale.status}`);
    const d = (await call(`/api/memories/${m1.id}`)).data;
    assert(d.revisions.length === 2, "revisions missing");
    const r = await call(`/api/memories/${m1.id}/restore`, { body: { version: 1 } });
    assert(r.data.memory.version === 3 && r.data.memory.content.startsWith("Multiply"), "restore failed");
  });

  await check("duplicate detection creates suggestion", async () => {
    const r = (await call("/api/memories", { body: { title: "Pricing rule: cost x 3", content: "Multiply cost (item + shipping) by 3 for Vinted pricing; min 15 EUR profit." } })).data;
    assert(r.duplicates.length > 0, "duplicate not detected");
    const s = (await call("/api/suggestions")).data;
    assert(s.suggestions.some((x: any) => x.type === "duplicate"), "no duplicate suggestion");
    const sg = s.suggestions.find((x: any) => x.type === "duplicate");
    const acc = await call(`/api/suggestions/${sg.id}`, { body: { action: "accept" } });
    assert(acc.status === 200, "accept failed");
    const dupMem = (await call(`/api/memories/${r.memory.id}`)).data.memory;
    assert(dupMem.status === "archived", "duplicate not archived on accept");
  });

  await check("manual link + unlink", async () => {
    const l = await call("/api/links", { body: { source_id: m3.id, target_id: m1.id, kind: "related" } });
    assert(l.status === 201, `link ${l.status}`);
    const d = (await call(`/api/memories/${m3.id}`)).data;
    const link = d.links.find((x: any) => x.other_id === m1.id);
    assert(link && !link.auto, "manual link missing");
    await call(`/api/links/${link.id}`, { method: "DELETE" });
    const d2 = (await call(`/api/memories/${m3.id}`)).data;
    assert(!d2.links.some((x: any) => x.id === link.id), "unlink failed");
  });

  await check("categories: create, rename, merge, delete keeps memories", async () => {
    const a = (await call("/api/categories", { body: { name: "Reselling tips", color: "#22d3ee" } })).data.category;
    const b = (await call("/api/categories", { body: { name: "Temp" } })).data.category;
    const mem = (await call("/api/memories", { body: { title: "Bundle discounts work", content: "Offer 10% off bundles", category_id: b.id } })).data.memory;
    const ren = await call(`/api/categories/${a.id}`, { method: "PATCH", body: { name: "Reselling playbook" } });
    assert(ren.data.category.slug === "reselling-playbook", "rename failed");
    const merged = await call("/api/categories/merge", { body: { sources: [b.id], target: a.id } });
    assert(merged.data.moved === 1, "merge didn't move");
    const m = (await call(`/api/memories/${mem.id}`)).data.memory;
    assert(m.category_id === a.id, "memory not moved");
    await call(`/api/categories/${a.id}`, { method: "DELETE" });
    const after = (await call(`/api/memories/${mem.id}`)).data.memory;
    assert(after && after.category_id === null, "memory lost on category delete");
  });

  await check("markdown import", async () => {
    const md = `# Habits\n\n## Work in the evenings\nkind: habit | importance: 4 | tags: focus\nI think best in the evenings with the door closed.\n\n## No phone while focusing\nPhone away. #focus\n`;
    const r = await call("/api/import", { body: { type: "markdown", text: md, fileName: "habits.md" } });
    assert(r.data.created === 2, `created ${JSON.stringify(r.data)}`);
    const again = await call("/api/import", { body: { type: "markdown", text: md, fileName: "habits.md" } });
    assert(again.data.skipped === 2, "exact duplicates not skipped");
    const s = (await call("/api/search?q=evenings")).data.results[0];
    assert(s.kind === "habit" && s.importance === 4 && s.tags.includes("focus"), "meta not parsed");
  });

  let exported: any;
  await check("exports: json, claude-md, memory-md, project, markdown", async () => {
    exported = (await call("/api/export?format=json")).data;
    assert(exported.format === "memory-universe" && exported.memories.length >= 6, "json export");
    const cm = (await call("/api/export?format=claude-md")).data as string;
    assert(cm.includes("# CLAUDE.md") && cm.includes("Pricing rule"), "CLAUDE.md missing content");
    const mm = (await call("/api/export?format=memory-md")).data as string;
    assert(mm.includes("## Decisions") && mm.includes("Use PostgreSQL"), "MEMORY.md");
    const pm = (await call(`/api/export?format=project&id=${project.id}`)).data as string;
    assert(pm.includes("# Vinted Hub") && pm.includes("## Decisions"), "project md");
    const md = (await call("/api/export?format=markdown")).data as string;
    assert(md.includes("## Learn chess openings"), "markdown export");
  });

  await check("backups: create + restore merges missing", async () => {
    const b = await call("/api/backups", { method: "POST" });
    assert(b.status === 201, "backup create");
    await call(`/api/memories/${m3.id}`, { method: "DELETE" });
    const r = await call(`/api/backups/${b.data.id}`, { method: "POST" });
    assert(r.data.created >= 1, `restore created ${JSON.stringify(r.data)}`);
    const s = (await call("/api/search?q=chess")).data.results;
    assert(s.length === 1, "chess memory not restored");
  });

  await check("CSRF: cross-origin cookie mutation blocked", async () => {
    const r = await call("/api/memories", { body: { title: "evil" }, origin: "https://evil.example" });
    assert(r.status === 403, `expected 403, got ${r.status}`);
  });

  let readToken = "", writeToken = "";
  await check("API tokens + scopes", async () => {
    readToken = (await call("/api/tokens", { body: { name: "ro", scopes: ["read"] } })).data.token;
    writeToken = (await call("/api/tokens", { body: { name: "Claude Code", scopes: ["read", "write"] } })).data.token;
    assert(readToken.startsWith("mu_") && writeToken.startsWith("mu_"), "token format");
    const ok = await call("/api/memories", { token: readToken });
    assert(ok.status === 200, "read with token");
    const denied = await call("/api/memories", { token: readToken, body: { title: "x" } });
    assert(denied.status === 403, `read token wrote: ${denied.status}`);
    const del = await call(`/api/memories/${m1.id}`, { token: writeToken, method: "DELETE" });
    assert(del.status === 401, `token must not delete (got ${del.status})`);
    const tokMgmt = await call("/api/tokens", { token: writeToken });
    assert(tokMgmt.status === 401, "token must not manage tokens");
    const bad = await call("/api/memories", { token: "mu_invalid" });
    assert(bad.status === 401, "invalid token accepted");
  });

  await check("v1 context + decisions", async () => {
    const ctx = await call(`/api/v1/context?project=Vinted%20Hub&q=pricing`, { token: readToken });
    assert(typeof ctx.data === "string" && ctx.data.includes("# Vinted Hub") && ctx.data.includes("Pricing rule"), "context md");
    const d = await call("/api/v1/decisions", { token: writeToken, body: { title: "Ship MVP first", decision: "Ship dashboard MVP before adding charts", project: "Vinted Hub" } });
    assert(d.status === 201 && d.data.memory.project_id === project.id, "decision not linked to project");
    const cm = await call("/api/v1/claude-md", { token: readToken });
    assert(String(cm.data).includes("CLAUDE.md"), "v1 claude-md");
  });

  await check("MCP: auth, initialize, tools, calls, protected updates", async () => {
    const noauth = await call("/api/mcp", { body: { jsonrpc: "2.0", id: 1, method: "initialize" } });
    assert(noauth.status === 401 && noauth.headers.get("www-authenticate"), "MCP without token not rejected");
    const rpc = (method: string, params?: unknown, token = writeToken) => call("/api/mcp", { token, body: { jsonrpc: "2.0", id: Math.floor(Math.random() * 1e6), method, params } });
    const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
    assert(init.data.result.serverInfo.name === "memory-universe" && init.data.result.protocolVersion === "2025-06-18", "initialize");
    const n = await call("/api/mcp", { token: writeToken, body: { jsonrpc: "2.0", method: "notifications/initialized" } });
    assert(n.status === 202, `notification status ${n.status}`);
    const list = await rpc("tools/list");
    const names = list.data.result.tools.map((t: any) => t.name);
    assert(names.includes("get_context") && names.includes("record_decision"), "tools missing");
    const roList = await rpc("tools/list", undefined, readToken);
    assert(!roList.data.result.tools.some((t: any) => t.name === "create_memory"), "read token sees write tools");
    const ctx = await rpc("tools/call", { name: "get_context", arguments: { project: "Vinted Hub", query: "pricing" } });
    assert(ctx.data.result.content[0].text.includes("Vinted Hub"), "get_context");
    const sr = await rpc("tools/call", { name: "search_memories", arguments: { query: "postgres" } });
    assert(sr.data.result.content[0].text.includes("PostgreSQL"), "search_memories");
    const cr = await rpc("tools/call", { name: "create_memory", arguments: { title: "Prefers numbered bullet points", content: "Wants answers as short numbered points 1-10.", kind: "preference", importance: 3 } });
    assert(cr.data.result.content[0].text.startsWith("Created memory"), "create_memory");
    // important memory (importance 5) -> must be queued, not applied
    const up = await rpc("tools/call", { name: "update_memory", arguments: { id: m1.id, content: "Cost × 4", change_note: "test" } });
    assert(up.data.result.content[0].text.includes("queued"), `important update not queued: ${up.data.result.content[0].text}`);
    const still = (await call(`/api/memories/${m1.id}`)).data.memory;
    assert(still.content.startsWith("Multiply"), "important memory was overwritten silently");
    const bad = await rpc("tools/call", { name: "get_memory", arguments: { id: "nope" } });
    assert(bad.data.result.isError, "invalid args should be tool error");
    const tok = (await call("/api/tokens")).data.tokens.find((t: any) => t.name === "Claude Code");
    assert(tok.last_used_via === "mcp", "token last_used_via not recorded");
  });

  await check("second brain: save_rule, dedupe, log_session, context", async () => {
    const rpc = (name: string, args: unknown) => call("/api/mcp", { token: writeToken, body: { jsonrpc: "2.0", id: 9, method: "tools/call", params: { name, arguments: args } } });
    const text = (r: any) => String(r.data.result?.content?.[0]?.text);
    const init = await call("/api/mcp", { token: writeToken, body: { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } } });
    assert(String(init.data.result.instructions).includes("save_rule"), "workflow instructions missing");
    const r1 = await rpc("save_rule", { rule: "Never use emojis in listings", quote: "nenaudok emoji skelbimuose", reason: "looks unprofessional" });
    assert(text(r1).includes("Rules for AI"), text(r1));
    const r2 = await rpc("save_rule", { rule: "Never use emojis in listings", quote: "nenaudok emoji skelbimuose", reason: "looks unprofessional" });
    assert(text(r2).includes("already stored"), `duplicate rule created: ${text(r2)}`);
    const pr = await rpc("save_rule", { rule: "Hub screens use dark theme", quote: "hubas tik tamsus", project: "Vinted Hub" });
    assert(text(pr).includes("only to this project"), text(pr));
    const otherCtx = String((await call(`/api/v1/context?q=chess`, { token: readToken })).data);
    assert(!otherCtx.includes("Hub screens use dark theme"), "project rule leaked into general context");
    const hubCtx = String((await call(`/api/v1/context?project=Vinted%20Hub`, { token: readToken })).data);
    assert(hubCtx.includes("Hub screens use dark theme"), "project rule missing from its project context");
    const d1 = await rpc("create_memory", { title: "Use PostgreSQL for the hub", content: "Decided to store Vinted Hub data in PostgreSQL." });
    assert(text(d1).startsWith("Not created"), `duplicate memory created: ${text(d1)}`);
    const l1 = await rpc("log_session", { summary: "Built profit page", next_steps: ["Add stock chart", "Test on phone"], project: "Vinted Hub" });
    assert(text(l1).includes("Next time: Vinted Hub"), text(l1));
    const l2 = await rpc("log_session", { summary: "Fixed bug", next_steps: ["Deploy"], project: "Vinted Hub" });
    assert(text(l2).includes("1 open points"), text(l2));
    const logs = (await call("/api/search?q=Log&tags=log")).data.results;
    assert(logs.length === 1 && logs[0].content.includes("Built profit page") && logs[0].content.includes("Fixed bug"), "log not appended to one daily note");
    const ctx = await call(`/api/v1/context?project=Vinted%20Hub&q=stock`, { token: readToken });
    assert(String(ctx.data).includes("Rules for AI") && String(ctx.data).includes("Never use emojis"), "rules missing from context");
    assert(String(ctx.data).includes("Next time") && String(ctx.data).includes("1. Deploy") && !String(ctx.data).includes("Add stock chart"), "next-time not replaced/returned");
  });

  await check("MCP via connector URL (token in path)", async () => {
    const r = await call(`/api/mcp/${readToken}`, { body: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
    assert(r.status === 200 && r.data.result.tools.some((t: any) => t.name === "get_context"), `connector tools/list: ${r.status}`);
    const bad = await call(`/api/mcp/mu_invalidinvalidinvalidinvalid`, { body: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
    assert(bad.status === 401, `invalid path token accepted: ${bad.status}`);
    const junk = await call(`/api/mcp/notatoken`, { body: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
    assert(junk.status === 401, "junk path token accepted");
  });

  await check("approve queued update applies it with history", async () => {
    const s = (await call("/api/suggestions")).data.suggestions.find((x: any) => x.type === "update" && x.memory_ids.includes(m1.id));
    assert(s, "update suggestion missing");
    await call(`/api/suggestions/${s.id}`, { body: { action: "accept" } });
    const m = (await call(`/api/memories/${m1.id}`)).data;
    assert(m.memory.content === "Cost × 4", "approved change not applied");
    assert(m.revisions.length >= 4, "history lost");
  });

  await check("timeline + settings", async () => {
    const t = (await call("/api/timeline")).data;
    assert(t.events.length > 5, "timeline empty");
    const s = await call("/api/settings", { method: "PATCH", body: { graphMode: "2d", lightweight: true } });
    assert(s.data.settings.graphMode === "2d", "settings not saved");
  });

  await check("AI endpoints degrade gracefully without key", async () => {
    const st = (await call("/api/ai/status")).data;
    if (st.ai) { console.log("    (AI configured — skipping no-key check)"); return; }
    const r = await call("/api/ai/chat", { body: { message: "What are my goals?" } });
    assert(r.status === 503, `expected 503 got ${r.status}`);
    const c = (await call("/api/ai/classify", { body: { title: "Chess tactics practice" } })).data;
    assert(c.via === "rules" && c.category_id === cats.find((x) => x.slug === "chess").id, "rules classify failed");
  });

  await check("JSON import round-trip into fresh state is idempotent", async () => {
    const r = await call("/api/import", { body: { type: "json", data: exported } });
    assert(r.status === 200 && r.data.created === 0, `re-import created duplicates: ${JSON.stringify(r.data)}`);
  });

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) { failures.forEach((f) => console.log(" - " + f)); process.exit(1); }
}

main().catch((e) => { console.error(e); process.exit(1); });
