import { z } from "zod";
import { db } from "@/lib/db";
import { createSession, rateLimit, verifyPassword } from "@/lib/auth";
import { HttpError, json, parseBody, route } from "@/lib/http";

const schema = z.object({ email: z.string().email(), password: z.string().min(1).max(200) });

export const POST = route(async (req) => {
  const body = await parseBody(req, schema);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  await rateLimit(`login:${ip}`, 20, 900);
  await rateLimit(`login:${body.email.toLowerCase()}`, 8, 900);
  const sql = await db();
  const [u] = await sql<{ id: string; password_hash: string }[]>`SELECT id, password_hash FROM users WHERE email = ${body.email.toLowerCase()}`;
  // constant-ish time: always run bcrypt
  const ok = await verifyPassword(body.password, u?.password_hash || "$2a$11$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv");
  if (!u || !ok) throw new HttpError(401, "Wrong email or password");
  await sql`DELETE FROM login_attempts WHERE key = ${`login:${body.email.toLowerCase()}`}`;
  await createSession(u.id);
  return json({ ok: true });
});
