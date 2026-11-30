import { z } from "zod";
import { authenticate } from "@/lib/auth";
import { HttpError, json, parseBody, route } from "@/lib/http";
import { importConversations, importJSON, importMarkdown, createBackup } from "@/lib/importer";
import { createMemory } from "@/lib/memories";
import { parsePlainTranscript } from "@/lib/parsers";

export const maxDuration = 300;

const conv = z.object({
  title: z.string().max(300),
  created_at: z.string().optional(),
  messages: z.array(z.object({ role: z.enum(["user", "assistant", "system"]), text: z.string().max(400_000) })).max(5000),
});

const schema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("conversations"), conversations: z.array(conv).min(1).max(200), source: z.string().max(100).default("conversation export") }),
  z.object({ type: z.literal("transcript"), text: z.string().min(1).max(600_000), title: z.string().max(300).default("Pasted conversation") }),
  z.object({ type: z.literal("markdown"), text: z.string().min(1).max(5_000_000), fileName: z.string().max(200).default("notes.md") }),
  z.object({ type: z.literal("json"), data: z.record(z.string(), z.unknown()) }),
  z.object({ type: z.literal("raw-note"), text: z.string().min(1).max(100_000), title: z.string().max(300).default("Imported note") }),
]);

export const POST = route(async (req) => {
  const a = await authenticate(req, { sessionOnly: true });
  const b = await parseBody(req, schema);
  switch (b.type) {
    case "conversations":
      return json(await importConversations(a.userId, b.conversations, b.source));
    case "transcript":
      return json(await importConversations(a.userId, [parsePlainTranscript(b.text, b.title)], "pasted transcript"));
    case "markdown":
      await createBackup(a.userId, "before markdown import");
      return json(await importMarkdown(a.userId, b.text, b.fileName));
    case "json":
      await createBackup(a.userId, "before json import");
      return json(await importJSON(a.userId, b.data as never));
    case "raw-note": {
      const r = await createMemory(a.userId, { title: b.title, content: b.text, status: "assumption", importance: 2, source: "import: raw note" }, "import");
      return json(r, 201);
    }
    default:
      throw new HttpError(400, "Unknown import type");
  }
});
