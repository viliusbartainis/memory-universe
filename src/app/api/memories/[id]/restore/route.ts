import { z } from "zod";
import { authenticate } from "@/lib/auth";
import { json, parseBody, route } from "@/lib/http";
import { restoreRevision } from "@/lib/memories";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const a = await authenticate(req, { sessionOnly: true });
  const { version } = await parseBody(req, z.object({ version: z.number().int().min(1) }));
  return json(await restoreRevision(a.userId, (await params).id, version));
});
