import { z } from "zod";
import { createSession, createUser, rateLimit, userCount } from "@/lib/auth";
import { HttpError, json, parseBody, route } from "@/lib/http";

const schema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(10, "Use at least 10 characters").max(200),
  name: z.string().max(100).optional(),
  setupToken: z.string().optional(),
});

/** Creates the owner account (first user). Additional accounts only if ALLOW_SIGNUP=true. */
export const POST = route(async (req) => {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  await rateLimit(`setup:${ip}`, 10, 3600);
  const body = await parseBody(req, schema);
  const n = await userCount();
  if (n > 0 && process.env.ALLOW_SIGNUP !== "true") throw new HttpError(403, "Sign-up is closed. Log in instead.");
  if (n === 0 && process.env.SETUP_TOKEN && body.setupToken !== process.env.SETUP_TOKEN) {
    throw new HttpError(403, "Invalid setup token (see SETUP_TOKEN on the server).");
  }
  try {
    const id = await createUser(body.email, body.password, body.name);
    await createSession(id);
    return json({ ok: true });
  } catch (e) {
    if (String((e as Error).message).includes("users_email_key")) throw new HttpError(409, "Email already registered");
    throw e;
  }
});
