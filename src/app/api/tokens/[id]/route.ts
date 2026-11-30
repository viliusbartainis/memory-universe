import { authenticate } from "@/lib/auth";
import { db } from "@/lib/db";
import { json, route } from "@/lib/http";

export const DELETE = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const a = await authenticate(req, { sessionOnly: true });
  const sql = await db();
  await sql`UPDATE api_tokens SET revoked_at = now() WHERE id = ${(await params).id} AND user_id = ${a.userId}`;
  return json({ ok: true });
});
