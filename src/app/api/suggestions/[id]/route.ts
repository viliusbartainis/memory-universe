import { z } from "zod";
import { authenticate } from "@/lib/auth";
import { json, parseBody, route } from "@/lib/http";
import { resolveSuggestion } from "@/lib/importer";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const a = await authenticate(req, { sessionOnly: true });
  const b = await parseBody(req, z.object({ action: z.enum(["accept", "dismiss"]), edits: z.record(z.string(), z.unknown()).optional() }));
  return json(await resolveSuggestion(a.userId, (await params).id, b.action, b.edits));
});
