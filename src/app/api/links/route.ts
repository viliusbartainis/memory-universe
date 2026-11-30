import { z } from "zod";
import { authenticate } from "@/lib/auth";
import { json, parseBody, route } from "@/lib/http";
import { addLink } from "@/lib/memories";
import { LINK_KINDS } from "@/lib/types";

export const POST = route(async (req) => {
  const a = await authenticate(req);
  const b = await parseBody(req, z.object({ source_id: z.string().uuid(), target_id: z.string().uuid(), kind: z.enum(LINK_KINDS).default("related") }));
  return json(await addLink(a.userId, b.source_id, b.target_id, b.kind), 201);
});
