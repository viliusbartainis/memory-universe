-- Memory Universe: initial schema
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- array_to_string is only STABLE; generated columns need an IMMUTABLE wrapper
CREATE OR REPLACE FUNCTION mu_tags_text(text[]) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT coalesce(array_to_string($1, ' '), '') $$;

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  name          text,
  password_hash text NOT NULL,
  settings      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE categories (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        text NOT NULL,
  slug        text NOT NULL,
  color       text NOT NULL DEFAULT '#a78bfa',
  description text,
  sort        int  NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, slug)
);

-- kind: note | fact | preference | instruction | decision | goal | task | idea | project | achievement | skill | habit
-- status: confirmed | assumption | outdated | archived
CREATE TABLE memories (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id  uuid REFERENCES categories(id) ON DELETE SET NULL,
  project_id   uuid REFERENCES memories(id) ON DELETE SET NULL,
  title        text NOT NULL,
  content      text NOT NULL DEFAULT '',
  kind         text NOT NULL DEFAULT 'note',
  status       text NOT NULL DEFAULT 'confirmed',
  importance   smallint NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
  tags         text[] NOT NULL DEFAULT '{}',
  source       text NOT NULL DEFAULT 'manual',
  task_status  text,            -- open | in_progress | done (only for kind=task/goal)
  due_at       timestamptz,
  version      int NOT NULL DEFAULT 1,
  embedding    real[],
  search       tsvector GENERATED ALWAYS AS (
                 setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
                 setweight(to_tsvector('simple', mu_tags_text(tags)), 'B') ||
                 setweight(to_tsvector('simple', coalesce(content, '')), 'C')
               ) STORED,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX memories_user_idx       ON memories(user_id, updated_at DESC);
CREATE INDEX memories_category_idx   ON memories(category_id);
CREATE INDEX memories_project_idx    ON memories(project_id);
CREATE INDEX memories_search_idx     ON memories USING gin(search);
CREATE INDEX memories_tags_idx       ON memories USING gin(tags);
CREATE INDEX memories_title_trgm_idx ON memories USING gin(title gin_trgm_ops);

-- kind: related | contradicts | supersedes | duplicate | part_of
CREATE TABLE memory_links (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_id  uuid NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
  target_id  uuid NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
  kind       text NOT NULL DEFAULT 'related',
  strength   real NOT NULL DEFAULT 0.5,
  auto       boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (source_id <> target_id),
  UNIQUE (source_id, target_id)
);
CREATE INDEX memory_links_user_idx   ON memory_links(user_id);
CREATE INDEX memory_links_target_idx ON memory_links(target_id);

CREATE TABLE memory_revisions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  memory_id   uuid NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version     int NOT NULL,
  snapshot    jsonb NOT NULL,
  changed_by  text NOT NULL DEFAULT 'user',   -- user | ai | api | mcp | import
  change_note text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX memory_revisions_memory_idx ON memory_revisions(memory_id, version DESC);

-- AI / system suggestions that require the owner's approval (never silently applied)
-- type: new | update | contradiction | duplicate | outdated
CREATE TABLE suggestions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       text NOT NULL,
  title      text NOT NULL,
  detail     text,
  payload    jsonb NOT NULL DEFAULT '{}'::jsonb,
  memory_ids uuid[] NOT NULL DEFAULT '{}',
  import_id  uuid,
  status     text NOT NULL DEFAULT 'pending', -- pending | accepted | dismissed
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX suggestions_user_idx ON suggestions(user_id, status, created_at DESC);

CREATE TABLE imports (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source     text NOT NULL,
  title      text NOT NULL,
  summary    text,
  stats      jsonb NOT NULL DEFAULT '{}'::jsonb,
  status     text NOT NULL DEFAULT 'done',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE chat_messages (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       text NOT NULL,
  content    text NOT NULL,
  memory_ids uuid[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_messages_user_idx ON chat_messages(user_id, created_at);

CREATE TABLE api_tokens (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         text NOT NULL,
  token_hash   text NOT NULL UNIQUE,
  prefix       text NOT NULL,
  scopes       text[] NOT NULL DEFAULT '{read}',
  last_used_at timestamptz,
  last_used_via text,
  revoked_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE backups (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason     text NOT NULL DEFAULT 'manual',
  data       jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX backups_user_idx ON backups(user_id, created_at DESC);

CREATE TABLE login_attempts (
  key        text PRIMARY KEY,
  count      int NOT NULL DEFAULT 0,
  window_at  timestamptz NOT NULL DEFAULT now()
);
