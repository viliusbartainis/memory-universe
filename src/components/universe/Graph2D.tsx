"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import ForceGraph2D, { type ForceGraphMethods } from "react-force-graph-2d";
import type { Category } from "@/lib/types";
import { clusterForce, categoryAnchors, glowCanvas, LINK_COLORS, linkEndId, seededRandom, type GLink, type GNode } from "./graphUtils";
import type { GraphHandle } from "./Graph3D";

interface Props {
  nodes: GNode[];
  links: GLink[];
  categories: Category[];
  selectedId: string | null;
  neighbors: Set<string>;
  highlight: Set<string> | null;
  quality: "high" | "medium" | "low";
  animations: boolean;
  showLabels: boolean;
  width: number;
  height: number;
  onSelect: (id: string | null) => void;
}

type FG = ForceGraphMethods<GNode, GLink>;

const Graph2D = forwardRef<GraphHandle, Props>(function Graph2D(p, ref) {
  const fg = useRef<FG | undefined>(undefined);
  const fitted = useRef(false);
  const radius = useMemo(() => 120 + Math.sqrt(p.nodes.length) * 12, [p.nodes.length]);

  useImperativeHandle(ref, () => ({
    flyTo: (id) => {
      const n = p.nodes.find((x) => x.id === id);
      if (!n || !fg.current || n.x === undefined) return;
      fg.current.centerAt(n.x, n.y, p.animations ? 900 : 0);
      fg.current.zoom(2.2, p.animations ? 900 : 0);
    },
    fit: () => fg.current?.zoomToFit(p.animations ? 700 : 0, 50),
  }), [p.nodes, p.animations]);

  useEffect(() => {
    const g = fg.current;
    if (!g) return;
    g.d3Force("cluster", clusterForce(categoryAnchors(p.categories, radius, false), 0.06) as never);
    const charge = g.d3Force("charge") as unknown as { strength?: (n: number) => void; distanceMax?: (n: number) => void } | undefined;
    charge?.strength?.(p.nodes.length > 1500 ? -10 : -26);
    charge?.distanceMax?.(radius);
    const link = g.d3Force("link") as unknown as { distance?: (fn: (l: GLink) => number) => void } | undefined;
    link?.distance?.((l: GLink) => 20 + (1 - l.strength) * 30);
    g.d3ReheatSimulation();
  }, [p.categories, radius, p.nodes.length]);

  // Screen-space background stars (precomputed, drawn every frame — very cheap)
  const stars = useMemo(() => {
    const rand = seededRandom(7);
    const n = p.quality === "high" ? 900 : p.quality === "medium" ? 500 : 250;
    return Array.from({ length: n }, () => ({ x: rand(), y: rand(), r: rand() * 1.1 + 0.2, a: 0.25 + rand() * 0.6, t: rand() * 6.28 }));
  }, [p.quality]);

  const focusSet = useMemo(() => (p.selectedId ? new Set([p.selectedId, ...p.neighbors]) : p.highlight), [p.selectedId, p.neighbors, p.highlight]);

  const drawBg = useCallback((ctx: CanvasRenderingContext2D) => {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const w = ctx.canvas.width, h = ctx.canvas.height;
    const g = ctx.createRadialGradient(w * 0.7, h * 0.2, 0, w * 0.7, h * 0.2, Math.max(w, h) * 0.7);
    g.addColorStop(0, "rgba(91,33,182,0.16)");
    g.addColorStop(1, "rgba(4,3,10,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const now = p.animations ? performance.now() / 1000 : 0;
    for (const s of stars) {
      ctx.globalAlpha = p.animations ? s.a * (0.7 + 0.3 * Math.sin(now + s.t)) : s.a;
      ctx.fillStyle = "#fff";
      ctx.fillRect(s.x * w, s.y * h, s.r * 1.5, s.r * 1.5);
    }
    ctx.restore();
  }, [stars, p.animations]);

  const drawNode = useCallback((n: GNode, ctx: CanvasRenderingContext2D, scale: number) => {
    const on = !focusSet || focusSet.has(n.id);
    const sel = n.id === p.selectedId;
    const r = n.size * (sel ? 1.6 : 1) * 0.9;
    ctx.globalAlpha = on ? (n.status === "outdated" ? 0.5 : n.status === "assumption" ? 0.8 : 1) : 0.1;
    const glow = r * (p.quality === "low" ? 2.4 : 3) / Math.max(1, Math.sqrt(scale) * 0.8);
    ctx.drawImage(glowCanvas(n.color, p.quality === "low" ? 32 : 64), (n.x || 0) - glow, (n.y || 0) - glow, glow * 2, glow * 2);
    if (sel) {
      ctx.strokeStyle = "rgba(255,255,255,0.8)";
      ctx.lineWidth = 0.6;
      ctx.lineWidth = 1 / scale; ctx.beginPath(); ctx.arc(n.x || 0, n.y || 0, r * 1.4, 0, Math.PI * 2); ctx.stroke();
    }
    const showLabel = p.showLabels && on && (sel || (focusSet && focusSet.size <= 40) || scale > 2.2 || (n.importance >= 5 && scale > 1.4));
    if (showLabel) {
      const fs = Math.max(10 / scale, 1.5);
      ctx.font = `500 ${fs}px Inter, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const t = n.title.length > 40 ? n.title.slice(0, 39) + "…" : n.title;
      ctx.fillStyle = "rgba(4,3,10,0.7)";
      const w = ctx.measureText(t).width;
      ctx.fillRect((n.x || 0) - w / 2 - 2 / scale, (n.y || 0) + r * 1.8, w + 4 / scale, fs * 1.25);
      ctx.fillStyle = "#ece9ff";
      ctx.fillText(t, n.x || 0, (n.y || 0) + r * 1.8 + fs * 0.1);
    }
    ctx.globalAlpha = 1;
  }, [focusSet, p.selectedId, p.quality, p.showLabels]);

  const isHot = useCallback((l: GLink) => {
    const a = linkEndId(l.source), b = linkEndId(l.target);
    if (p.selectedId) return a === p.selectedId || b === p.selectedId;
    if (p.highlight) return p.highlight.has(a) && p.highlight.has(b);
    return false;
  }, [p.selectedId, p.highlight]);
  const anyFocus = !!focusSet;

  return (
    <ForceGraph2D<GNode, GLink>
      ref={fg}
      width={p.width}
      height={p.height}
      graphData={{ nodes: p.nodes, links: p.links }}
      backgroundColor="#04030a"
      onRenderFramePre={drawBg}
      nodeCanvasObject={drawNode}
      nodePointerAreaPaint={(n, color, ctx) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(n.x || 0, n.y || 0, n.size * 1.6, 0, Math.PI * 2); ctx.fill(); }}
      nodeLabel={(n) => n.title}
      linkColor={(l) => {
        const rgb = LINK_COLORS[l.kind] || LINK_COLORS.related;
        if (!anyFocus) return `rgba(${rgb},${0.14 + l.strength * 0.16})`;
        return isHot(l) ? `rgba(${rgb},0.85)` : `rgba(${rgb},0.03)`;
      }}
      linkWidth={(l) => (anyFocus && isHot(l) ? 1.2 : 0.5)}
      linkDirectionalParticles={(l) => (p.animations && anyFocus && isHot(l) ? 2 : 0)}
      linkDirectionalParticleWidth={2}
      linkDirectionalParticleSpeed={0.008}
      linkDirectionalParticleColor={() => "#f5f3ff"}
      autoPauseRedraw={!p.animations}
      enableNodeDrag
      warmupTicks={p.nodes.length > 500 ? 80 : 20}
      cooldownTicks={p.quality === "low" ? 80 : 200}
      d3AlphaDecay={0.03}
      d3VelocityDecay={0.35}
      onEngineStop={() => { if (!fitted.current) { fitted.current = true; fg.current?.zoomToFit(p.animations ? 600 : 0, 60); } }}
      onNodeClick={(n) => p.onSelect(n.id)}
      onBackgroundClick={() => p.onSelect(null)}
    />
  );
});

export default Graph2D;
