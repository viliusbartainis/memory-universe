import { authenticate } from "@/lib/auth";
import { json, parseBody, route } from "@/lib/http";
import { deleteMemory, getMemoryDetail, memoryPatch, updateMemory } from "@/lib/memories";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (req, { params }) => {
  const a = await authenticate(req);
  return json(await getMemoryDetail(a.userId, (await params).id));
});

export const PATCH = route<Ctx>(async (req, { params }) => {
  const a = await authenticate(req);
  const body = await parseBody(req, memoryPatch);
  return json(await updateMemory(a.userId, (await params).id, body, a.via === "token" ? "api" : "user"));
});

export const DELETE = route<Ctx>(async (req, { params }) => {
  const a = await authenticate(req, { sessionOnly: true });
  return json(await deleteMemory(a.userId, (await params).id));
});
