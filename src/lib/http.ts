import { NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";

export class HttpError extends Error {
  constructor(public status: number, message: string, public extra?: Record<string, unknown>) {
    super(message);
  }
}

export function json(data: unknown, init?: number | ResponseInit) {
  return NextResponse.json(data, typeof init === "number" ? { status: init } : init);
}

export async function parseBody<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new HttpError(400, "Invalid JSON body");
  }
  return schema.parse(body);
}

export function errorResponse(e: unknown) {
  if (e instanceof HttpError) return json({ error: e.message, ...e.extra }, e.status);
  if (e instanceof ZodError) {
    return json({ error: "Validation failed", issues: e.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }, 400);
  }
  console.error(e);
  const msg = e instanceof Error && /DATABASE_URL|AUTH_SECRET/.test(e.message) ? e.message : "Internal server error";
  return json({ error: msg }, 500);
}

type Handler<C> = (req: Request, ctx: C) => Promise<Response>;
/** Wraps a route handler with uniform error handling. */
export function route<C = { params: Promise<Record<string, string>> }>(fn: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    try {
      return await fn(req, ctx);
    } catch (e) {
      return errorResponse(e);
    }
  };
}
