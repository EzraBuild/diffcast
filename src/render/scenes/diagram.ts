import type { SKRSContext2D } from "@napi-rs/canvas";
import type { Scene } from "../../script/schema.ts";
import { drawHeadline, easeOut } from "../frame.ts";
import { drawMono, fitPath } from "../text.ts";
import { LAYOUT as L } from "../theme.ts";
import type { PrepareScene } from "./types.ts";

export interface Box {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Puts each box one column after the last box that points to it, so arrows run right. */
export function layoutBoxes(nodes: Scene["nodes"], edges: Scene["edges"]): Box[] {
  const col = new Map(nodes.map((n) => [n.id, 0]));
  const order = new Map(nodes.map((n, i) => [n.id, i]));
  // Arrows back to an earlier box are loops: they don't push columns apart.
  const forward = edges.filter((e) => (order.get(e.from) ?? 0) < (order.get(e.to) ?? 0));
  for (let pass = 0; pass < nodes.length; pass++)
    for (const e of forward)
      col.set(e.to, Math.max(col.get(e.to) ?? 0, (col.get(e.from) ?? 0) + 1));
  const cols = Math.max(...col.values()) + 1;
  const w = Math.min(360, (L.w - (cols - 1) * 150) / cols);
  const gap = cols > 1 ? (L.w - cols * w) / (cols - 1) : 0;
  const h = 112;
  const left = cols === 1 ? L.x + (L.w - w) / 2 : L.x;
  return nodes.map((n) => {
    const c = col.get(n.id) ?? 0;
    const peers = nodes.filter((m) => col.get(m.id) === c);
    const row = peers.indexOf(n);
    const step = L.contentH / peers.length;
    return {
      id: n.id,
      label: n.label.replaceAll("`", ""),
      x: left + c * (w + gap),
      y: L.contentY + step * row + (step - h) / 2,
      w,
      h,
    };
  });
}

type Point = [number, number];

export interface Route {
  points: Point[];
  label: Point;
}

const middle = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** A right-angled path from one box to another that stays in the gaps between columns. */
export function route(a: Box, b: Box, boxes: Box[]): Route {
  const ay = a.y + a.h / 2;
  const by = b.y + b.h / 2;
  if (a.x === b.x) {
    const down = b.y > a.y;
    const x = a.x + a.w / 2;
    const from: Point = [x, down ? a.y + a.h : a.y];
    const to: Point = [x, down ? b.y : b.y + b.h];
    return { points: [from, to], label: middle(from, to) };
  }
  if (b.x > a.x) {
    const mx = b.x - (b.x - (a.x + a.w)) / 2;
    const p: Point[] = [
      [a.x + a.w, ay],
      [mx, ay],
      [mx, by],
      [b.x, by],
    ];
    return {
      points: p,
      label: ay === by ? middle([a.x + a.w, ay], [b.x, by]) : [mx, (ay + by) / 2],
    };
  }
  // Back to an earlier column. It runs beside the forward arrow, on the side that does
  // not cross it, and its label sits next to the box it returns to.
  const side = ay <= by ? 30 : -30;
  const between = boxes.some((c) => c.x > b.x && c.x < a.x);
  const gap = between ? 60 : (a.x - (b.x + b.w)) / 2;
  const out = a.x - gap + (between ? 0 : 46);
  if (!between) {
    const p: Point[] = [
      [a.x, ay + side],
      [out, ay + side],
      [out, by + side],
      [b.x + b.w, by + side],
    ];
    if (ay === by)
      return {
        points: [
          [a.x, ay + side],
          [b.x + b.w, by + side],
        ],
        label: middle([a.x, ay + side], [b.x + b.w, by + side]),
      };
    return { points: p, label: middle([b.x + b.w, by + side], [out - 46, by + side]) };
  }
  // Other columns are in the way: go underneath everything.
  const low = Math.max(...boxes.map((c) => c.y + c.h)) + 34;
  const into = b.x + b.w + 60;
  const p: Point[] = [
    [a.x, ay + side],
    [out, ay + side],
    [out, low],
    [into, low],
    [into, by + side],
    [b.x + b.w, by + side],
  ];
  return { points: p, label: [(out + into) / 2, low] };
}

function drawRoute(ctx: SKRSContext2D, pts: Point[], part: number, color: string): void {
  const lens = pts
    .slice(1)
    .map((q, i) => Math.hypot(q[0] - (pts[i]?.[0] ?? 0), q[1] - (pts[i]?.[1] ?? 0)));
  let left = lens.reduce((a, b) => a + b, 0) * part;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  let tip: Point = pts[0] ?? [0, 0];
  let angle = 0;
  ctx.moveTo(...tip);
  for (const [i, q] of pts.slice(1).entries()) {
    const len = lens[i] ?? 0;
    if (left <= 0) break;
    if (len === 0) continue;
    const k = Math.min(1, left / len);
    angle = Math.atan2(q[1] - tip[1], q[0] - tip[0]);
    tip = [tip[0] + (q[0] - tip[0]) * k, tip[1] + (q[1] - tip[1]) * k];
    ctx.lineTo(...tip);
    left -= len;
  }
  ctx.stroke();
  ctx.save();
  ctx.translate(...tip);
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-14, -7);
  ctx.lineTo(-14, 7);
  ctx.fill();
  ctx.restore();
}

export const prepareDiagram: PrepareScene = ({ timed, palette: p }) => {
  const { scene } = timed;
  const boxes = layoutBoxes(scene.nodes, scene.edges);
  const byId = new Map(boxes.map((b) => [b.id, b]));
  const spoken = (timed.captions.at(-1)?.end ?? timed.duration) - 1;
  const step = Math.max(0.35, Math.min(1.6, spoken / Math.max(1, scene.edges.length)));

  return (ctx, t) => {
    drawHeadline(ctx, p, scene, { y: L.headlineY, size: 54, minSize: 36 });
    const alpha = ctx.globalAlpha;
    const labels: Array<() => void> = [];
    scene.edges.forEach((e, i) => {
      const a = byId.get(e.from);
      const b = byId.get(e.to);
      const part = easeOut((t - 0.8 - i * step) / 0.6);
      if (!a || !b || a === b || part <= 0) return;
      const path = route(a, b, boxes);
      drawRoute(ctx, path.points, part, p.accent);
      const [cx, cy] = path.label;
      if (e.label)
        labels.push(() => {
          ctx.globalAlpha = alpha * part;
          const text = e.label.replaceAll("`", "");
          const short = text.length > 26 ? `${text.slice(0, 25)}…` : text;
          ctx.font = '400 19px "Geist Mono"';
          const w = ctx.measureText(short).width + 20;
          ctx.fillStyle = p.bg;
          ctx.fillRect(cx - w / 2, cy - 17, w, 34);
          drawMono(ctx, short, cx, cy, p.muted, { size: 19, align: "center" });
          ctx.globalAlpha = alpha;
        });
    });
    boxes.forEach((b, i) => {
      ctx.globalAlpha = alpha * easeOut((t - 0.1 - i * 0.12) / 0.4);
      ctx.fillStyle = p.panel;
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = p.tick;
      ctx.lineWidth = 1;
      ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w, b.h);
      const label = fitPath(ctx, b.label, b.w - 32, 24);
      drawMono(ctx, label, b.x + b.w / 2, b.y + b.h / 2, p.fg, {
        size: 24,
        weight: 500,
        align: "center",
      });
      ctx.globalAlpha = alpha;
    });
    for (const draw of labels) draw();
  };
};
