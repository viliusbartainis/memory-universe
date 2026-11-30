import type { Category, GraphData, GraphNode } from "@/lib/types";

export interface GNode extends GraphNode {
  color: string;
  size: number;
  x?: number; y?: number; z?: number;
  vx?: number; vy?: number; vz?: number;
  fx?: number; fy?: number; fz?: number;
}
export interface GLink {
  source: string | GNode;
  target: string | GNode;
  kind: string;
  strength: number;
}

export interface UniverseFilters {
  hiddenCategories: Set<string>;
  showArchived: boolean;
  showOutdated: boolean;
  minImportance: number;
}

export const LINK_COLORS: Record<string, string> = {
  related: "167,139,250",
  part_of: "96,165,250",
  contradicts: "251,113,133",
  supersedes: "251,191,36",
  duplicate: "244,114,182",
};

export const linkEndId = (e: string | GNode) => (typeof e === "string" ? e : e.id);

/** Build graph data, reusing previous node objects so the layout stays stable across refreshes. */
export function buildGraph(data: GraphData, catById: Map<string, Category>, f: UniverseFilters, prev: Map<string, GNode>) {
  const nodes: GNode[] = [];
  const keep = new Set<string>();
  for (const n of data.nodes) {
    if (!f.showArchived && n.status === "archived") continue;
    if (!f.showOutdated && n.status === "outdated") continue;
    if (n.importance < f.minImportance) continue;
    if (f.hiddenCategories.has(n.category_id || "none")) continue;
    const color = (n.category_id && catById.get(n.category_id)?.color) || "#cbd5e1";
    const size = 2 + n.importance * 1.6;
    const p = prev.get(n.id);
    const node: GNode = p ? Object.assign(p, n, { color, size }) : { ...n, color, size };
    nodes.push(node);
    keep.add(n.id);
  }
  prev.clear();
  for (const n of nodes) prev.set(n.id, n);
  const links: GLink[] = data.links
    .filter((l) => keep.has(l.source as string) && keep.has(l.target as string))
    .map((l) => ({ source: l.source as string, target: l.target as string, kind: l.kind, strength: l.strength }));
  return { nodes, links };
}

export function neighborsOf(id: string | null, links: GLink[]) {
  const s = new Set<string>();
  if (!id) return s;
  for (const l of links) {
    const a = linkEndId(l.source), b = linkEndId(l.target);
    if (a === id) s.add(b);
    else if (b === id) s.add(a);
  }
  return s;
}

/** Category anchors arranged on a two-armed spiral galaxy disc. */
export function categoryAnchors(categories: Category[], radius: number, three: boolean) {
  const anchors = new Map<string, { x: number; y: number; z: number }>();
  const list = [...categories, { id: "none" } as Category];
  list.forEach((c, i) => {
    const arm = i % 2;
    const t = (i / list.length) * 2.2 + 0.35;
    const ang = t * Math.PI * 1.25 + arm * Math.PI;
    const r = radius * (0.25 + t * 0.42);
    anchors.set(c.id, {
      x: Math.cos(ang) * r,
      y: three ? Math.sin(i * 1.7) * radius * 0.12 : Math.sin(ang) * r,
      z: three ? Math.sin(ang) * r : 0,
    });
  });
  return anchors;
}

/** d3 force pulling each node toward its category anchor (galaxy clustering). */
export function clusterForce(anchors: Map<string, { x: number; y: number; z: number }>, strength = 0.06) {
  let nodes: GNode[] = [];
  const force = (alpha: number) => {
    const k = strength * alpha;
    for (const n of nodes) {
      const a = anchors.get(n.category_id || "none");
      if (!a || n.x === undefined) continue;
      n.vx = (n.vx || 0) + (a.x - n.x) * k;
      n.vy = (n.vy || 0) + (a.y - (n.y || 0)) * k;
      if (n.z !== undefined) n.vz = (n.vz || 0) + (a.z - n.z) * k;
    }
  };
  force.initialize = (ns: GNode[]) => { nodes = ns; };
  return force;
}

/** Radial glow sprite texture: white core → category colour → transparent. */
const glowCache = new Map<string, HTMLCanvasElement>();
export function glowCanvas(color: string, size = 64) {
  const key = `${color}:${size}`;
  const hit = glowCache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.12, "rgba(255,255,255,0.95)");
  g.addColorStop(0.22, hexA(color, 0.9));
  g.addColorStop(0.45, hexA(color, 0.28));
  g.addColorStop(1, hexA(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  glowCache.set(key, c);
  return c;
}

export function hexA(hex: string, a: number) {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((x) => x + x).join("") : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function seededRandom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
