import { z } from "zod";
import { authenticate } from "@/lib/auth";
import { db } from "@/lib/db";
import { json, parseBody, route } from "@/lib/http";

const schema = z.object({
  graphMode: z.enum(["3d", "2d"]).optional(),
  quality: z.enum(["auto", "high", "medium", "low"]).optional(),
  animations: z.boolean().optional(),
  lightweight: z.boolean().optional(),
  showLabels: z.boolean().optional(),
  name: z.string().max(100).optional(),
});

export const PATCH = route(async (req) => {
  const a = await authenticate(req, { sessionOnly: true });
  const { name, ...settings } = await parseBody(req, schema);
  const sql = await db();
  const [u] = await sql`UPDATE users SET settings = settings || ${sql.json(settings)}, name = coalesce(${name ?? null}, name)
    WHERE id = ${a.userId} RETURNING settings, name`;
  return json(u);
});
