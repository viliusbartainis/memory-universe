import { db } from "@/lib/db";
import { json } from "@/lib/http";

export async function GET() {
  try {
    const sql = await db();
    await sql`SELECT 1`;
    return json({ ok: true, db: "up" });
  } catch (e) {
    return json({ ok: false, db: "down", error: e instanceof Error && /DATABASE_URL/.test(e.message) ? e.message : "database unreachable" }, 503);
  }
}
