import type { SKRSContext2D } from "@napi-rs/canvas";
import { fileCount } from "../../context/types.ts";
import { clamp01, easeOut } from "../frame.ts";
import { drawMono, drawRich, layoutRich, phrase, type TextStyle } from "../text.ts";
import { LAYOUT as L } from "../theme.ts";
import type { PrepareScene } from "./types.ts";

const CELL = 16;
const GAP = 4;

/** Squares for the diff stat: green for added, red for removed, at least one of each side. */
export function statCells(additions: number, deletions: number, max = 40): ("add" | "del")[] {
  const total = additions + deletions;
  if (total === 0) return [];
  // Grows with the size of the change but slowly: 10 lines and 10,000 both fit.
  const count = Math.min(max, Math.max(2, Math.round(Math.log2(total + 1) * 3)));
  let add = Math.round((additions / total) * count);
  if (additions > 0) add = Math.max(1, add);
  if (deletions > 0) add = Math.min(count - 1, add);
  return Array.from({ length: count }, (_, i) => (i < add ? "add" : "del"));
}

export const prepareIntro: PrepareScene = ({ timed, ctx: pr, palette: p }) => {
  const { scene } = timed;
  const title = phrase(scene.title) || phrase(pr.title);
  const sub = phrase(scene.subtitle);
  const cells = statCells(pr.additions, pr.deletions);
  const n = fileCount(pr);
  const files = `${n} ${n === 1 ? "file" : "files"}`;
  let layout: ReturnType<typeof fitHeadline> | undefined;

  function fitHeadline(ctx: SKRSContext2D) {
    for (let size = 124; ; size -= 8) {
      const a: TextStyle = { size, weight: 600, color: p.fg, tracking: -0.045 };
      const b: TextStyle = { ...a, color: p.dim };
      const top = layoutRich(ctx, title, L.w, a);
      const bottom = layoutRich(ctx, sub, L.w, b);
      if (top.length + bottom.length <= 4 && (top.length + bottom.length) * size <= 480)
        return { a, b, top, bottom, lh: size * 1.06 };
      if (size <= 60) return { a, b, top: top.slice(0, 4), bottom: [], lh: size * 1.06 };
    }
  }

  return (ctx, t) => {
    layout ??= fitHeadline(ctx);
    const { a, b, top, bottom, lh } = layout;
    const block = (top.length + bottom.length) * lh;
    const y = 330 + Math.max(0, (400 - block) / 2) + a.size * 0.3;
    const alpha = ctx.globalAlpha;

    drawMono(ctx, `@${pr.author}`, L.x, 168, p.muted, { size: 20 });
    const branch = `${pr.headRef} → ${pr.baseRef}`;
    drawMono(ctx, branch.length > 70 ? `${branch.slice(0, 69)}…` : branch, L.x + L.w, 168, p.dim, {
      size: 20,
      align: "right",
    });
    drawRich(ctx, top, L.x, y, lh, a);
    ctx.globalAlpha = alpha * easeOut((t - 0.25) / 0.6);
    drawRich(ctx, bottom, L.x, y + top.length * lh, lh, b);
    ctx.globalAlpha = alpha;

    const sy = 826;
    let x: number = L.x;
    for (const [i, c] of cells.entries()) {
      ctx.globalAlpha = alpha * clamp01((t - 0.3 - i * 0.02) / 0.15);
      ctx.fillStyle = c === "add" ? p.addFg : p.delFg;
      ctx.fillRect(x, sy - CELL / 2, CELL, CELL);
      x += CELL + GAP;
    }
    ctx.globalAlpha = alpha;
    x += 20;
    x += drawMono(ctx, `+${pr.additions}`, x, sy, p.addFg, { size: 22, weight: 500 }) + 16;
    x += drawMono(ctx, `−${pr.deletions}`, x, sy, p.delFg, { size: 22, weight: 500 }) + 28;
    drawMono(ctx, files, x, sy, p.muted, { size: 22 });
    drawMono(ctx, "DIFFCAST", L.x + L.w, sy, p.dim, { size: 18, align: "right", weight: 500 });
  };
};
