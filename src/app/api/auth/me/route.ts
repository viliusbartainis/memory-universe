import { currentUser, userCount } from "@/lib/auth";
import { aiEnabled, aiModel } from "@/lib/ai";
import { embeddingsEnabled } from "@/lib/embeddings";
import { ensureDailyBackup } from "@/lib/importer";
import { json, route } from "@/lib/http";

export const GET = route(async () => {
  const user = await currentUser();
  if (!user) {
    const n = await userCount();
    return json({
      user: null,
      needsSetup: n === 0,
      signupOpen: n === 0 || process.env.ALLOW_SIGNUP === "true",
      setupTokenRequired: n === 0 && !!process.env.SETUP_TOKEN,
    });
  }
  ensureDailyBackup(user.id).catch((e) => console.error("auto backup failed", e));
  return json({
    user,
    features: { ai: aiEnabled(), aiModel: aiEnabled() ? aiModel() : null, semantic: embeddingsEnabled() },
  });
});
