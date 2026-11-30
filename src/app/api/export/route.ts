import { authenticate } from "@/lib/auth";
import { HttpError, json, route } from "@/lib/http";
import { exportJSON, generateClaudeMd, generateMarkdownExport, generateMemoryMd, generateProjectMd } from "@/lib/exporters";

function file(body: string, name: string, type: string, download: boolean) {
  return new Response(body, {
    headers: {
      "content-type": `${type}; charset=utf-8`,
      "cache-control": "no-store",
      ...(download ? { "content-disposition": `attachment; filename="${name}"` } : {}),
    },
  });
}

export const GET = route(async (req) => {
  const a = await authenticate(req);
  const url = new URL(req.url);
  const format = url.searchParams.get("format") || "json";
  const download = url.searchParams.get("download") === "1";
  const base = url.origin;
  switch (format) {
    case "json": {
      const data = await exportJSON(a.userId);
      return download ? file(JSON.stringify(data, null, 2), `memory-universe-${new Date().toISOString().slice(0, 10)}.json`, "application/json", true) : json(data);
    }
    case "claude-md":
      return file(await generateClaudeMd(a.userId, base), "CLAUDE.md", "text/markdown", download);
    case "memory-md":
      return file(await generateMemoryMd(a.userId), "MEMORY.md", "text/markdown", download);
    case "markdown":
      return file(await generateMarkdownExport(a.userId), "memory-universe.md", "text/markdown", download);
    case "project": {
      const id = url.searchParams.get("id");
      if (!id) throw new HttpError(400, "id required");
      const md = await generateProjectMd(a.userId, id);
      if (!md) throw new HttpError(404, "Project not found");
      const name = (md.split("\n")[0].replace(/^#\s*/, "").replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase() || "project") + ".md";
      return file(md, name, "text/markdown", download);
    }
    default:
      throw new HttpError(400, "Unknown format");
  }
});
