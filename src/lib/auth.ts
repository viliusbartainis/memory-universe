import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { db } from "./db";
import { HttpError } from "./http";
import { DEFAULT_CATEGORIES, slugify } from "./categories";

export const SESSION_COOKIE = "mu_session";
const SESSION_DAYS = 30;

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error("AUTH_SECRET must be set (at least 32 characters)");
  return new TextEncoder().encode(s);
}

export type Scope = "read" | "write";
export interface AuthContext {
  userId: string;
  via: "session" | "token";
  scopes: Scope[];
  tokenId?: string;
}

export async function createSession(userId: string) {
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(secret());
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 86400,
  });
}

export async function clearSession() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}

async function sessionUserId(): Promise<string | null> {
  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE)?.value;
  if (!raw) return null;
  try {
    const { payload } = await jwtVerify(raw, secret(), { algorithms: ["HS256"] });
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

export function hashToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function generateApiToken() {
  return "mu_" + crypto.randomBytes(30).toString("base64url");
}

async function tokenAuth(req: Request, via: string): Promise<AuthContext | null> {
  const header = req.headers.get("authorization") || "";
  const m = header.match(/^Bearer\s+(\S+)$/i);
  const raw = m?.[1] || req.headers.get("x-api-key");
  if (!raw) return null;
  return authenticateRawToken(raw, via);
}

/** Validates a plaintext API token (used for header auth and connector URLs). */
export async function authenticateRawToken(raw: string, via: string): Promise<AuthContext> {
  if (!/^mu_[A-Za-z0-9_-]{20,}$/.test(raw)) throw new HttpError(401, "Invalid or revoked API token");
  const sql = await db();
  const rows = await sql<{ id: string; user_id: string; scopes: string[] }[]>`
    SELECT id, user_id, scopes FROM api_tokens
    WHERE token_hash = ${hashToken(raw)} AND revoked_at IS NULL LIMIT 1`;
  if (!rows.length) throw new HttpError(401, "Invalid or revoked API token");
  const t = rows[0];
  await sql`UPDATE api_tokens SET last_used_at = now(), last_used_via = ${via} WHERE id = ${t.id}`;
  return { userId: t.user_id, via: "token", scopes: t.scopes as Scope[], tokenId: t.id };
}

/**
 * Authenticates a request via session cookie or `Authorization: Bearer <token>`.
 * Cookie-authenticated mutations must come from the same origin (CSRF protection).
 */
export async function authenticate(
  req: Request,
  opts: { scope?: Scope; sessionOnly?: boolean; via?: string } = {},
): Promise<AuthContext> {
  const scope = opts.scope ?? (req.method === "GET" || req.method === "HEAD" ? "read" : "write");
  if (!opts.sessionOnly) {
    const t = await tokenAuth(req, opts.via || "api");
    if (t) {
      if (!t.scopes.includes(scope)) throw new HttpError(403, `Token lacks '${scope}' scope`);
      return t;
    }
  }
  const userId = await sessionUserId();
  if (!userId) throw new HttpError(401, "Not authenticated");
  if (req.method !== "GET" && req.method !== "HEAD") {
    const origin = req.headers.get("origin");
    const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
    if (origin && host && new URL(origin).host !== host) throw new HttpError(403, "Cross-origin request blocked");
  }
  const sql = await db();
  const exists = await sql`SELECT 1 FROM users WHERE id = ${userId}`;
  if (!exists.length) throw new HttpError(401, "Session user no longer exists");
  return { userId, via: "session", scopes: ["read", "write"] };
}

export async function currentUser() {
  const id = await sessionUserId();
  if (!id) return null;
  const sql = await db();
  const rows = await sql<{ id: string; email: string; name: string | null; settings: Record<string, unknown> }[]>`
    SELECT id, email, name, settings FROM users WHERE id = ${id}`;
  return rows[0] || null;
}

export async function userCount() {
  const sql = await db();
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM users`;
  return n;
}

export async function hashPassword(pw: string) {
  return bcrypt.hash(pw, 11);
}
export async function verifyPassword(pw: string, hash: string) {
  return bcrypt.compare(pw, hash);
}

/** Simple DB-backed rate limiter (works across serverless instances). */
export async function rateLimit(key: string, max: number, windowSec: number) {
  const sql = await db();
  const [row] = await sql<{ count: number }[]>`
    INSERT INTO login_attempts (key, count, window_at) VALUES (${key}, 1, now())
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN login_attempts.window_at < now() - make_interval(secs => ${windowSec}) THEN 1 ELSE login_attempts.count + 1 END,
      window_at = CASE WHEN login_attempts.window_at < now() - make_interval(secs => ${windowSec}) THEN now() ELSE login_attempts.window_at END
    RETURNING count`;
  if (row.count > max) throw new HttpError(429, "Too many attempts. Try again later.");
}

export async function createUser(email: string, password: string, name?: string) {
  const sql = await db();
  const hash = await hashPassword(password);
  return sql.begin(async (tx) => {
    const [u] = await tx<{ id: string }[]>`
      INSERT INTO users (email, name, password_hash) VALUES (${email.toLowerCase()}, ${name || null}, ${hash}) RETURNING id`;
    let i = 0;
    for (const c of DEFAULT_CATEGORIES) {
      await tx`INSERT INTO categories (user_id, name, slug, color, description, sort)
               VALUES (${u.id}, ${c.name}, ${slugify(c.name)}, ${c.color}, ${c.description}, ${i++})`;
    }
    return u.id;
  });
}
