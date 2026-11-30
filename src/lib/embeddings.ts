/** Optional semantic search via Voyage AI embeddings (server-side only). */
export function embeddingsEnabled() {
  return !!process.env.VOYAGE_API_KEY;
}

export async function embed(texts: string[], inputType: "document" | "query" = "document"): Promise<number[][] | null> {
  if (!embeddingsEnabled() || texts.length === 0) return null;
  try {
    const res = await fetch("https://api.voyageai.com/v1/embeddings", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.VOYAGE_API_KEY}` },
      body: JSON.stringify({
        model: process.env.VOYAGE_MODEL || "voyage-3.5-lite",
        input: texts.map((t) => t.slice(0, 8000)),
        input_type: inputType,
      }),
    });
    if (!res.ok) {
      console.error("Voyage embeddings failed", res.status, await res.text());
      return null;
    }
    const data = (await res.json()) as { data: { embedding: number[]; index: number }[] };
    return data.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
  } catch (e) {
    console.error("Voyage embeddings error", e);
    return null;
  }
}

export function cosine(a: number[], b: number[]) {
  let dot = 0, na = 0, nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export function memoryEmbeddingText(m: { title: string; content: string; tags?: string[] }) {
  return `${m.title}\n${(m.tags || []).join(", ")}\n${m.content}`;
}
