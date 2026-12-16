import type { Sentence } from "../../script/schema.ts";
import { drawHeadline, easeOut, hairline } from "../frame.ts";
import { clampLines, drawMono, drawRich, fitPath, layoutRich, type TextStyle } from "../text.ts";
import { LAYOUT as L } from "../theme.ts";
import { type PrepareScene, sourceLabel } from "./types.ts";

/** Risks and test steps: numbered rows, each with the place in the PR it comes from. */
export const prepareList: PrepareScene = ({ timed, shown, palette: p }) => {
  const { scene } = timed;
  const test = scene.type === "test";
  const rowH = Math.min(214, L.contentH / Math.max(1, scene.items.length));
  const style: TextStyle = { size: 40, weight: 500, color: p.fg, tracking: -0.02 };
  const numX = L.x + 24;
  const textX = L.x + 150;
  const sources = (s: Sentence) => {
    const labels = s.refs.flatMap((r) => sourceLabel(r, shown) ?? []);
    // Code first: it is what a reviewer will open.
    return [...new Set(labels)].toSorted(
      (a, b) => Number(b.includes(":")) - Number(a.includes(":")),
    );
  };

  return (ctx, t) => {
    drawHeadline(ctx, p, scene, { y: L.headlineY, size: 54, minSize: 36 });
    const alpha = ctx.globalAlpha;
    scene.items.forEach((item, i) => {
      const seen = easeOut((t - 0.25 - i * 0.45) / 0.5);
      ctx.globalAlpha = alpha * seen;
      const top = L.contentY + i * rowH;
      const dx = (1 - seen) * 24;
      hairline(ctx, p.hairline, L.x, Math.round(top), L.x + L.w, Math.round(top));
      const lines = clampLines(layoutRich(ctx, item.text, L.x + L.w - textX - 24, style), 2);
      const first = top + 68;
      if (test) {
        ctx.strokeStyle = p.tick;
        ctx.lineWidth = 2;
        ctx.strokeRect(numX + 1, first - 27, 26, 26);
      } else {
        drawMono(ctx, String(i + 1).padStart(2, "0"), numX, first - 13, p.accent, {
          size: 28,
          weight: 500,
        });
      }
      drawRich(ctx, lines, textX + dx, first, 50, style);
      const label = sources(item)
        .slice(0, 2)
        .map((s) => fitPath(ctx, s, 640, 20));
      drawMono(ctx, label.join("   "), textX + dx, first + (lines.length - 1) * 50 + 42, p.dim, {
        size: 20,
      });
    });
    ctx.globalAlpha = alpha;
    const end = Math.round(L.contentY + scene.items.length * rowH);
    if (end < L.captionY - 20) hairline(ctx, p.hairline, L.x, end, L.x + L.w, end);
  };
};
