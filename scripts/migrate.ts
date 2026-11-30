import { runMigrations, sql } from "../src/lib/db";

async function main() {
  const done = await runMigrations();
  console.log(done.length ? `Applied: ${done.join(", ")}` : "Database is up to date.");
  await sql().end();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
