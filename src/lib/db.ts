import postgres from "postgres";
import fs from "node:fs";
import path from "node:path";

type Sql = ReturnType<typeof postgres>;

const g = globalThis as unknown as { __muSql?: Sql; __muMigrated?: Promise<void> };

function createClient(): Sql {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is not configured");
  // Neon/Supabase URLs may carry libpq-only params that postgres.js would forward
  // to the server as startup settings (and the server rejects them).
  const u = new URL(raw);
  for (const p of ["channel_binding", "pgbouncer", "connect_timeout", "options"]) u.searchParams.delete(p);
  let url = u.toString();
  const isLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  // Precedence: sslmode in the URL > DATABASE_SSL env > auto (remote hosts use SSL)
  const urlSsl = u.searchParams.get("sslmode");
  const sslEnv = urlSsl ? (urlSsl === "disable" ? "disable" : "require") : process.env.DATABASE_SSL;
  u.searchParams.delete("sslmode");
  const ssl = sslEnv === "disable" ? false : sslEnv === "require" || !isLocal ? "require" : false;
  url = u.toString();
  return postgres(url, {
    ssl,
    max: Number(process.env.DATABASE_POOL_MAX || 5),
    idle_timeout: 20,
    connect_timeout: 15,
    prepare: !raw.includes("pgbouncer=true") && !raw.includes("-pooler."),
    onnotice: () => {},
  });
}

export function sql(): Sql {
  if (!g.__muSql) g.__muSql = createClient();
  return g.__muSql;
}

export function migrationsDir() {
  return path.join(process.cwd(), "db", "migrations");
}

/** Applies pending SQL migrations exactly once per process. */
export async function runMigrations(db: Sql = sql()): Promise<string[]> {
  await db`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
  const applied = new Set((await db<{ name: string }[]>`SELECT name FROM schema_migrations`).map((r) => r.name));
  const files = fs.readdirSync(migrationsDir()).filter((f) => f.endsWith(".sql")).sort();
  const done: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const content = fs.readFileSync(path.join(migrationsDir(), file), "utf8");
    await db.begin(async (tx) => {
      await tx.unsafe(content);
      await tx`INSERT INTO schema_migrations (name) VALUES (${file})`;
    });
    done.push(file);
  }
  return done;
}

export async function db(): Promise<Sql> {
  const client = sql();
  if (!g.__muMigrated) {
    g.__muMigrated = runMigrations(client).then(() => undefined).catch((e) => {
      g.__muMigrated = undefined;
      throw e;
    });
  }
  await g.__muMigrated;
  return client;
}
