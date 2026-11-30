"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import ForceGraph3D, { type ForceGraphMethods } from "react-force-graph-3d";
import * as THREE from "three";
import type { Category } from "@/lib/types";
import { clusterForce, categoryAnchors, glowCanvas, LINK_COLORS, linkEndId, seededRandom, type GLink, type GNode } from "./graphUtils";

export interface GraphHandle {
  flyTo: (id: string) => void;
  fit: () => void;
}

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
type NodeObj = THREE.Object3D & { __sprite?: THREE.Sprite; __label?: THREE.Sprite };

const texCache = new Map<string, THREE.Texture>();
function glowTexture(color: string) {
  let t = texCache.get(color);
  if (!t) {
    t = new THREE.CanvasTexture(glowCanvas(color, 64));
    t.colorSpace = THREE.SRGBColorSpace;
    texCache.set(color, t);
  }
  return t;
}

function textSprite(text: string) {
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d")!;
  const font = "500 28px Inter, system-ui, sans-serif";
  ctx.font = font;
  const label = text.length > 34 ? text.slice(0, 33) + "…" : text;
  const w = Math.ceil(ctx.measureText(label).width) + 24;
  c.width = w; c.height = 44;
  ctx.font = font;
  ctx.fillStyle = "rgba(8,6,20,0.65)";
  ctx.beginPath(); ctx.roundRect(0, 0, w, 44, 10); ctx.fill();
  ctx.fillStyle = "#ece9ff";
  ctx.textBaseline = "middle";
  ctx.fillText(label, 12, 23);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(w / 6, 44 / 6, 1);
  return s;
}

const Graph3D = forwardRef<GraphHandle, Props>(function Graph3D(p, ref) {
  const fg = useRef<FG | undefined>(undefined);
  const bgRef = useRef<THREE.Group | null>(null);
  const objs = useRef(new Map<string, NodeObj>());
  const fitted = useRef(false);

  const radius = useMemo(() => 140 + Math.sqrt(p.nodes.length) * 14, [p.nodes.length]);

  useImperativeHandle(ref, () => ({
    flyTo: (id) => {
      const n = p.nodes.find((x) => x.id === id);
      if (!n || !fg.current || n.x === undefined) return;
      const dist = 70 + n.size * 3;
      const len = Math.hypot(n.x, n.y || 0, n.z || 0) || 1;
      const r = 1 + dist / len;
      fg.current.cameraPosition({ x: n.x * r, y: (n.y || 0) * r + 10, z: (n.z || 0) * r }, { x: n.x, y: n.y || 0, z: n.z || 0 }, p.animations ? 1400 : 0);
    },
    fit: () => fg.current?.zoomToFit(p.animations ? 900 : 0, 60),
  }), [p.nodes, p.animations]);

  // Forces: galaxy clustering by category + gentler charge for big graphs
  useEffect(() => {
    const g = fg.current;
    if (!g) return;
    g.d3Force("cluster", clusterForce(categoryAnchors(p.categories, radius, true), 0.05) as never);
    const charge = g.d3Force("charge") as unknown as { strength?: (n: number) => void; distanceMax?: (n: number) => void } | undefined;
    charge?.strength?.(p.nodes.length > 800 ? -18 : -40);
    charge?.distanceMax?.(radius * 1.2);
    const link = g.d3Force("link") as unknown as { distance?: (fn: (l: GLink) => number) => void } | undefined;
    link?.distance?.((l: GLink) => 30 + (1 - l.strength) * 40);
    g.d3ReheatSimulation();
  }, [p.categories, radius, p.nodes.length]);

  // Background: starfield + nebulae (added once)
  useEffect(() => {
    const g = fg.current;
    if (!g || bgRef.current) return;
    const scene = g.scene();
    const group = new THREE.Group();
    const count = p.quality === "high" ? 7000 : p.quality === "medium" ? 3500 : 1400;
    const rand = seededRandom(42);
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const palette = [[1, 1, 1], [0.8, 0.75, 1], [0.7, 0.8, 1], [1, 0.8, 0.95]];
    for (let i = 0; i < count; i++) {
      const r = 1800 + rand() * 2600;
      const th = rand() * Math.PI * 2, ph = Math.acos(2 * rand() - 1);
      pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      pos[i * 3 + 1] = r * Math.sin(ph) * Math.sin(th) * 0.6;
      pos[i * 3 + 2] = r * Math.cos(ph);
      const c = palette[Math.floor(rand() * palette.length)], b = 0.45 + rand() * 0.55;
      col[i * 3] = c[0] * b; col[i * 3 + 1] = c[1] * b; col[i * 3 + 2] = c[2] * b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const starTex = new THREE.CanvasTexture(glowCanvas("#ffffff", 32));
    group.add(new THREE.Points(geo, new THREE.PointsMaterial({ size: p.quality === "low" ? 7 : 9, map: starTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true })));
    if (p.quality !== "low") {
      const neb = [["#7c3aed", -900, 200, -1400, 1700], ["#2563eb", 1100, -300, -900, 1400], ["#db2777", 300, 500, 1300, 1200], ["#4f46e5", -1200, -400, 900, 1500]] as const;
      for (const [c, x, y, z, s] of neb) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(nebulaCanvas(c)), transparent: true, opacity: p.quality === "high" ? 0.07 : 0.1, depthWrite: false, blending: THREE.AdditiveBlending }));
        sp.position.set(x, y, z);
        sp.scale.set(s, s, 1);
        group.add(sp);
      }
    }
    scene.add(group);
    bgRef.current = group;
    scene.fog = null;

    if (p.quality === "high") {
      import("three/examples/jsm/postprocessing/UnrealBloomPass.js").then(({ UnrealBloomPass }) => {
        const bloom = new UnrealBloomPass(new THREE.Vector2(p.width, p.height), 0.55, 0.45, 0.35);
        g.postProcessingComposer().addPass(bloom);
      }).catch(() => {});
    }
    const renderer = g.renderer() as THREE.WebGLRenderer;
    renderer.setPixelRatio(p.quality === "high" ? Math.min(window.devicePixelRatio, 2) : p.quality === "medium" ? Math.min(window.devicePixelRatio, 1.5) : 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Early framing (before the simulation fully cools down)
  useEffect(() => {
    const t = setTimeout(() => { if (!fitted.current) fg.current?.zoomToFit(p.animations ? 800 : 0, 40); }, 1600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Slow drift of the background (paused when tab hidden or animations off)
  useEffect(() => {
    if (!p.animations) return;
    let raf = 0;
    const tick = () => {
      if (bgRef.current && !document.hidden) bgRef.current.rotation.y += 0.00012;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [p.animations]);

  const nodeObject = useCallback((n: GNode) => {
    const group = new THREE.Group() as NodeObj;
    const mat = new THREE.SpriteMaterial({ map: glowTexture(n.color), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const s = new THREE.Sprite(mat);
    const scale = n.size * 3.2;
    s.scale.set(scale, scale, 1);
    group.add(s);
    group.__sprite = s;
    objs.current.set(n.id, group);
    return group;
  }, []);

  // Selection / search highlight: dim unrelated stars, show labels for focus set
  useEffect(() => {
    const focusSet = p.selectedId ? new Set([p.selectedId, ...p.neighbors]) : p.highlight;
    for (const n of p.nodes) {
      const o = objs.current.get(n.id);
      if (!o?.__sprite) continue;
      const on = !focusSet || focusSet.has(n.id);
      (o.__sprite.material as THREE.SpriteMaterial).opacity = on ? (n.status === "assumption" ? 0.65 : n.status === "outdated" ? 0.45 : 0.9) : 0.07;
      const sel = n.id === p.selectedId;
      const sc = n.size * (sel ? 5 : 3.2);
      o.__sprite.scale.set(sc, sc, 1);
      const wantLabel = p.showLabels && ((focusSet && focusSet.has(n.id) && (focusSet.size <= 40)) || (!focusSet && n.importance >= 5 && p.quality !== "low"));
      if (wantLabel && !o.__label) {
        o.__label = textSprite(n.title);
        o.__label.position.set(0, n.size * 2.4 + 5, 0);
        o.add(o.__label);
      } else if (!wantLabel && o.__label) {
        o.remove(o.__label);
        (o.__label.material as THREE.SpriteMaterial).map?.dispose();
        o.__label.material.dispose();
        o.__label = undefined;
      }
    }
  }, [p.selectedId, p.neighbors, p.highlight, p.nodes, p.showLabels, p.quality]);

  const isHot = useCallback((l: GLink) => {
    const a = linkEndId(l.source), b = linkEndId(l.target);
    if (p.selectedId) return a === p.selectedId || b === p.selectedId;
    if (p.highlight) return p.highlight.has(a) && p.highlight.has(b);
    return false;
  }, [p.selectedId, p.highlight]);

  const anyFocus = !!p.selectedId || !!p.highlight;
  const many = p.links.length > 3000;

  return (
    <ForceGraph3D<GNode, GLink>
      ref={fg}
      width={p.width}
      height={p.height}
      graphData={{ nodes: p.nodes, links: p.links }}
      backgroundColor="#04030a"
      showNavInfo={false}
      nodeThreeObject={nodeObject}
      nodeLabel={(n) => `<div class="graph-label">${escapeHtml(n.title)}</div>`}
      nodeRelSize={4}
      linkColor={(l) => {
        const rgb = LINK_COLORS[l.kind] || LINK_COLORS.related;
        if (!anyFocus) return `rgba(${rgb},${many ? 0.12 : 0.22 + l.strength * 0.18})`;
        return isHot(l) ? `rgba(${rgb},0.9)` : `rgba(${rgb},0.03)`;
      }}
      linkWidth={(l) => (anyFocus && isHot(l) && p.quality !== "low" ? 0.8 : 0)}
      linkOpacity={1}
      linkDirectionalParticles={(l) => (p.animations && anyFocus && isHot(l) ? 2 : 0)}
      linkDirectionalParticleWidth={1.6}
      linkDirectionalParticleSpeed={0.006}
      linkDirectionalParticleColor={() => "#f5f3ff"}
      enableNodeDrag={p.quality !== "low"}
      warmupTicks={p.nodes.length > 500 ? 60 : 20}
      cooldownTicks={p.quality === "low" ? 80 : 200}
      d3AlphaDecay={0.03}
      d3VelocityDecay={0.35}
      rendererConfig={{ antialias: p.quality !== "low", alpha: false, powerPreference: p.quality === "low" ? "low-power" : "high-performance" }}
      onEngineStop={() => { if (!fitted.current) { fitted.current = true; fg.current?.zoomToFit(p.animations ? 800 : 0, 40); } }}
      onNodeClick={(n) => p.onSelect(n.id)}
      onBackgroundClick={() => p.onSelect(null)}
    />
  );
});

function nebulaCanvas(color: string) {
  const s = 256;
  const c = document.createElement("canvas");
  c.width = c.height = s;
  const ctx = c.getContext("2d")!;
  const rand = seededRandom(color.charCodeAt(1) * 31);
  for (let i = 0; i < 6; i++) {
    const x = s * (0.35 + rand() * 0.3), y = s * (0.35 + rand() * 0.3);
    const r = Math.min(x, y, s - x, s - y) * (0.7 + rand() * 0.3); // stays inside canvas: no hard edges
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color + "aa");
    g.addColorStop(1, color + "00");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  }
  return c;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export default Graph3D;
