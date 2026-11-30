import { authenticate } from "@/lib/auth";
import { aiEnabled, aiModel } from "@/lib/ai";
import { embeddingsEnabled } from "@/lib/embeddings";
import { json, route } from "@/lib/http";

export const GET = route(async (req) => {
  await authenticate(req, { sessionOnly: true });
  return json({ ai: aiEnabled(), model: aiEnabled() ? aiModel() : null, semantic: embeddingsEnabled() });
});
