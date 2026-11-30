import { authenticate } from "@/lib/auth";
import { json, route } from "@/lib/http";
import { searchMemories } from "@/lib/search";

export const GET = route(async (req) => {
  const a = await authenticate(req);
  return json(await searchMemories(a.userId, Object.fromEntries(new URL(req.url).searchParams)));
});
