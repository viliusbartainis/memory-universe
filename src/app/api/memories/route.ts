import { authenticate } from "@/lib/auth";
import { json, parseBody, route } from "@/lib/http";
import { createMemory, memoryInput } from "@/lib/memories";
import { searchMemories } from "@/lib/search";

export const GET = route(async (req) => {
  const a = await authenticate(req);
  const params = Object.fromEntries(new URL(req.url).searchParams);
  return json(await searchMemories(a.userId, params));
});

export const POST = route(async (req) => {
  const a = await authenticate(req);
  const body = await parseBody(req, memoryInput);
  const res = await createMemory(a.userId, { ...body, source: a.via === "token" && body.source === "manual" ? "api" : body.source }, a.via === "token" ? "api" : "user");
  return json(res, 201);
});
