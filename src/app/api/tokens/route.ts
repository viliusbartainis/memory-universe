import { z } from "zod";
import { authenticate, generateApiToken, hashToken } from "@/lib/auth";
import { db } from "@/lib/db";
import { json, parseBody, route } from "@/lib/http";

export const GET = route(async (req) => {
  const a = await authenticate(req, { sessionOnly: true });
  const sql = await db();
  return json({ tokens: await sql`SELECT id, name, prefix, scopes, last_used_at, last_used_via, created_at, revoked_at FROM api_tokens WHERE user_id = ${a.userId} ORDER BY created_at DESC` });
});

/** The plaintext token is returned once and only its SHA-256 hash is stored. */
export const POST = route(async (req) => {
  const a = await authenticate(req, { sessionOnly: true });
  const b = await parseBody(req, z.object({ name: z.string().trim().min(1).max(80), scopes: z.array(z.enum(["read", "write"])).min(1).default(["read"]) }));
  const token = generateApiToken();
  const sql = await db();
  const [t] = await sql`INSERT INTO api_tokens (user_id, name, token_hash, prefix, scopes)
    VALUES (${a.userId}, ${b.name}, ${hashToken(token)}, ${token.slice(0, 10)}, ${[...new Set(b.scopes)]}) RETURNING id, name, prefix, scopes, created_at`;
  return json({ token, ...t }, 201);
});
