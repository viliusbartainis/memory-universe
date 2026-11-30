import { authenticate } from "@/lib/auth";
import { json, route } from "@/lib/http";
import { graphData, listCategories } from "@/lib/memories";

export const GET = route(async (req) => {
  const a = await authenticate(req);
  const [g, categories] = await Promise.all([graphData(a.userId), listCategories(a.userId)]);
  return json({ ...g, categories });
});
