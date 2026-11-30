import { authenticate } from "@/lib/auth";
import { json, route } from "@/lib/http";
import { removeLink } from "@/lib/memories";

export const DELETE = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const a = await authenticate(req, { sessionOnly: true });
  await removeLink(a.userId, (await params).id);
  return json({ ok: true });
});
