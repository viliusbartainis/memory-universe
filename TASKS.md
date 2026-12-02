# Task list

## Done ✓
- [x] Architecture, PostgreSQL schema + auto migrations
- [x] Owner auth (bcrypt, JWT cookie, setup token, rate limits, CSRF origin check)
- [x] Memories CRUD, revision history, restore, optimistic concurrency (409 on stale edits)
- [x] Auto-linking, duplicate detection, rule-based + AI categorisation
- [x] 18 default categories; create / rename / recolor / merge / delete (memories kept)
- [x] 3D galaxy (sprites, starfield, nebulae, bloom on high) + 2D canvas map, highlight + dimming, fly-to
- [x] Memory panel (content, links, metadata, history, edit, delete, link/unlink)
- [x] Universal search (Ctrl+K): keyword + fuzzy (+ semantic with Voyage), filters, fly-to-star
- [x] Views: All memories, Projects, Goals, Tasks, Library, Timeline, Import & Export, Integrations, Settings, Review inbox
- [x] Import: ChatGPT/Claude exports (browser-parsed), pasted transcripts, Markdown/Obsidian, JSON
- [x] Export: JSON, Markdown, CLAUDE.md, MEMORY.md, per-project .md, context packs
- [x] AI: chat with sources, extraction → review, consistency check (contradictions/outdated/duplicates)
- [x] MCP server (7 tools, scoped tokens, protected updates) + REST v1 + hook recipe
- [x] Backups: daily auto, pre-import, on delete; download + merge restore
- [x] Adaptive quality, lightweight mode, animation toggle, responsive/mobile layout
- [x] E2E smoke test (22 checks) + AI pipeline verified against a mock API + browser screenshots

- [x] Deployed: Render Free (web) + Neon Free (Postgres)
- [x] claude.ai custom connector (/api/mcp/<token>) — verified with real data
- [x] Second-brain workflow: save_rule, log_session, Start/Rules/Next-time hubs, no duplicates, project-scoped rules

## Next
- [ ] Verify in-app AI features with a real `ANTHROPIC_API_KEY` (optional, paid)
- [ ] pgvector for semantic search beyond ~10k memories
- [ ] Obsidian vault export as .zip (one file per memory with [[links]])
- [ ] OAuth for MCP (currently bearer token; works with Claude Code `--header`)
