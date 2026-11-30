# Memory Universe

Your personal AI memory as an interactive galaxy. Every memory is a star, every relationship a connection. It's a long-term memory that Claude Code (and other tools) can read from and write to, so you stop re-explaining your context.

- **3D galaxy + 2D map:** stars sized by importance, coloured by category, clustered into constellations. Select a star to highlight its connections.
- **Memory engine:** create, edit and delete memories with full revision history (restore any version). Related memories auto-link, duplicates get detected, and confirmed facts are kept apart from assumptions.
- **AI (optional, server-side):** chat over your memories with the sources shown, extraction from ChatGPT/Claude exports, contradiction and outdated checks. Results go to a **Review inbox** and are never written silently.
- **Claude integration:** an authenticated MCP server, a REST API, CLAUDE.md / MEMORY.md / per-project files, context packs, and a SessionStart hook recipe.
- **Search:** instant keyword + fuzzy search, optional semantic search (Voyage), filters by category, tag, date and importance, and fly-to-star.
- **Data:** PostgreSQL, automatic daily backups, import/export (JSON, Markdown/Obsidian), revocable API tokens.
- **Runs in Chrome:** nothing to install. Adaptive graphics, a lightweight mode and an animations toggle. Usable with thousands of memories (tested with 3,000).

## Greitas startas (Chromebook, tik naršyklė)

1. Susikurk nemokamą Postgres DB [neon.tech](https://neon.tech) → nukopijuok *connection string*.
2. Įkelk šį projektą į savo GitHub repo (privatų).
3. [vercel.com](https://vercel.com) → **Add New → Project** → pasirink repo.
4. **Environment Variables** įrašyk: `DATABASE_URL`, `AUTH_SECRET` (bet koks 48+ simbolių atsitiktinis tekstas), `SETUP_TOKEN` (slaptažodis pirmai paskyrai), nebūtina: `ANTHROPIC_API_KEY`.
5. **Deploy** → atsidaryk svetainę → sukurk paskyrą (įvesk `SETUP_TOKEN`).
6. **Integrations** → sukurk tokeną → nukopijuok `claude mcp add …` komandą ten, kur naudoji Claude Code.

DB lentelės susikuria automatiškai pirmo užklausimo metu.

## Configuration

Copy `.env.example` → `.env.local` (local) or set the variables in your host's dashboard.

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string (Neon, Supabase, Vercel Postgres, Render…) |
| `AUTH_SECRET` | yes | ≥32 chars, signs session cookies |
| `SETUP_TOKEN` | recommended | Required to create the first (owner) account. Without it, the first visitor can claim the instance |
| `ALLOW_SIGNUP` | no | `true` allows more accounts after the first |
| `ANTHROPIC_API_KEY` | no | Enables AI chat, import extraction, consistency checks, AI categorisation |
| `ANTHROPIC_MODEL` | no | Default `claude-opus-5-5` |
| `VOYAGE_API_KEY` | no | Enables semantic search (embeddings) |
| `DATABASE_SSL` | no | `require` / `disable` (auto: required for non-localhost) |

Requires PostgreSQL 13+ with the `pgcrypto` and `pg_trgm` extensions (available on Neon, Supabase, Vercel Postgres and Render).

## Local development

```bash
npm install
cp .env.example .env.local   # fill DATABASE_URL and AUTH_SECRET
npm run migrate              # optional; also runs automatically on first request
npm run dev
```

Tests (against a running dev instance with a fresh database):

```bash
BASE_URL=http://localhost:3000 npm test
```

## Connecting Claude Code

1. In the app, open **Integrations → New token** (read + write).
2. On the machine running Claude Code, run:

   ```bash
   claude mcp add --transport http memory-universe https://YOUR-APP/api/mcp --header "Authorization: Bearer mu_…"
   ```

3. Add the snippet from the Integrations page to your project's `CLAUDE.md` so Claude calls `get_context` before work and `record_decision` after.
4. **Integrations** shows "Claude via MCP ✓" only once a real MCP call has arrived.

MCP tools: `get_context`, `search_memories`, `get_memory`, `list_projects`, `create_memory`, `record_decision`, `update_memory`. If a token tries to change an important memory (importance ≥ 4, confirmed), the change is queued in the Review inbox for your approval.

REST (bearer token): `GET /api/v1/context?project=&q=`, `GET|POST /api/v1/memories`, `GET|PATCH /api/v1/memories/:id`, `POST /api/v1/decisions`, `GET /api/v1/claude-md`.

## Security

- Passwords are hashed with bcrypt. Sessions use HS256 JWTs in httpOnly, SameSite=Lax cookies, and cross-origin cookie mutations are rejected.
- API tokens are stored as SHA-256 hashes, scoped `read`/`write` and revocable. Tokens cannot delete memories, manage tokens or restore backups.
- Login and setup are rate-limited in the database, so the limits work across serverless instances.
- All AI and embedding calls run server-side. No keys or credentials ever reach the browser.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for design decisions and [TASKS.md](TASKS.md) for the task list.
