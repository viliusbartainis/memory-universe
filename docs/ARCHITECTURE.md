# Architecture & decisions

## Stack
- **Next.js 16 (App Router) + TypeScript + Tailwind v4**: one deployable unit (UI + API), Vercel-native.
- **PostgreSQL via `postgres` (porsager)**: no ORM and no binary engines, so cold starts stay small and the SQL is explicit. Migrations are plain SQL files in `db/migrations`. They apply automatically once per process (`schema_migrations` table) or via `npm run migrate`.
- **react-force-graph-3d / -2d (three.js)**: 3D WebGL galaxy and a 2D canvas map. Both are lazy-loaded, so the 3D bundle only loads when it's used.
- **@anthropic-ai/sdk**: server-side only, with structured outputs (JSON schema), streaming, and server-side refusal fallback on supported models.

## Data model (`db/migrations/001_init.sql`)
- `memories`: title, content, category, optional `project_id` (a project is just a memory with `kind=project`), `kind`, `status` (`confirmed | assumption | outdated | archived`), importance 1–5, tags, source, task fields, `version`, optional `embedding real[]`, and a generated `tsvector` (`simple` config, which handles both Lithuanian and English).
- `memory_revisions`: a full snapshot per version, plus who changed it (`user | ai | api | mcp | import`) and why. Restoring a version creates a new version, so nothing is lost.
- `memory_links`: typed edges (`related | part_of | contradicts | supersedes | duplicate`), marked auto or manual.
- `suggestions`: the Review inbox. AI extractions, duplicates, contradictions, and protected updates wait here for approval.
- `api_tokens` (hashed), `backups` (JSON snapshots), `imports`, `chat_messages`, `login_attempts`.

## Key decisions
1. **Nothing is written silently by AI.** Conversation extraction produces suggestions, not memories. If MCP or an API token tries to update an important (≥4) confirmed memory, the change is queued for approval. Every write goes into revision history.
2. **Auto-linking without AI.** Related memories are found from full-text overlap, shared tags, trigram title similarity, project membership and (optionally) embedding cosine. It's deterministic, free and instant. Manual links are never overwritten.
3. **Auto-categorisation in layers.** An explicit category wins. Otherwise transparent keyword and kind rules apply (`src/lib/categories.ts`). The editor's ✨ button asks AI when it's configured.
4. **Search** combines a prefix tsquery, trigram similarity and ILIKE in one SQL query. When `VOYAGE_API_KEY` is set, semantic scores are merged in. Without pgvector, cosine runs in Node, which is fine up to roughly 10k memories. pgvector is the upgrade path.
5. **MCP is stateless Streamable HTTP with JSON responses** (no SSE, no sessions). That works on serverless and is supported by Claude Code's `--transport http`. Auth is a bearer token.
6. **Chromebook performance.** Quality is auto-detected from `deviceMemory`, core count and screen size. Low quality means pixel ratio 1, fewer background stars, no bloom, no nebulae, no blur, and no node dragging. Large graphs (>1,500 on low, >4,000 on medium) automatically use the 2D canvas. Lightweight mode and an animations toggle are in Settings, and `prefers-reduced-motion` is respected. Node objects are reused across refreshes, so the layout doesn't jump.
7. **Big chat exports are parsed in the browser.** Only the conversations you select get uploaded, so a 100 MB export never hits the server.
8. **Backups**: one daily automatic backup, triggered lazily when the app is used, so no cron is needed. Backups are also made before every import or restore and for every deleted memory. The 30 most recent are kept. Restore is a non-destructive merge.

## Request auth matrix
| Route group | Session | Bearer token |
|---|---|---|
| memories / search / graph / export (read) | ✓ | read |
| create / update memories, decisions | ✓ (same origin) | write |
| delete memories, categories mgmt, tokens, backups, import, AI chat | ✓ | ✗ |
| `/api/mcp` | ✗ | read (write tools need write) |
