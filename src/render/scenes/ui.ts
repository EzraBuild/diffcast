import { type Image, loadImage, type SKRSContext2D } from "@napi-rs/canvas";
import { clamp01, drawHeadline, hairline } from "../frame.ts";
import { drawMono } from "../text.ts";
import { LAYOUT as L } from "../theme.ts";
import type { PrepareScene } from "./types.ts";

const BAR = 44;
const GUTTER = 32;

/**
 * Screenshots of the changed page, scrolling down together. The left one is the live site
 * as it is now, which may be newer than where the PR started, so it is not called "before".
 */
export const prepareUi: PrepareScene = async ({ timed, palette: p, preview }) => {
  if (!preview) throw new Error("A ui scene needs screenshots");
  const after = await loadImage(preview.after);
  const before = preview.before ? await loadImage(preview.before) : undefined;
  const panes: Array<{ label: string; image: Image; accent: boolean }> = [
    ...(before ? [{ label: "LIVE SITE", image: before, accent: false }] : []),
    { label: before ? "THIS PR" : "PREVIEW", image: after, accent: true },
  ];
  const w = (L.w - GUTTER * (panes.length - 1)) / panes.length;
  const h = L.contentH - BAR;
  const hidden = (image: Image) => Math.max(0, image.height - (h * image.width) / w);
  // Both pages move by the same amount, so the same parts stay level for comparing.
  const travel = Math.max(...panes.map((pane) => hidden(pane.image)));

  return (ctx: SKRSContext2D, t: number) => {
    drawHeadline(ctx, p, timed.scene, { y: L.headlineY, size: 54, minSize: 36 });
    // Hold, scroll through the page, hold.
    const k = clamp01((t - 1) / Math.max(0.5, timed.duration - 1.8));
    const eased = k * k * (3 - 2 * k);
    panes.forEach((pane, i) => {
      const x = L.x + i * (w + GUTTER);
      const y = L.contentY;
      drawMono(ctx, pane.label, x, y + BAR / 2 - 4, pane.accent ? p.accent : p.muted, {
        size: 18,
        weight: 500,
      });
      const scale = w / pane.image.width;
      const view = h / scale;
      const sy = Math.min(hidden(pane.image), travel * eased);
      const sh = Math.min(view, pane.image.height - sy);
      ctx.fillStyle = p.panel;
      ctx.fillRect(x, y + BAR, w, h);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(pane.image, 0, sy, pane.image.width, sh, x, y + BAR, w, sh * scale);
      for (const ly of [y + BAR, y + BAR + h]) hairline(ctx, p.hairline, x, ly, x + w, ly);
      for (const lx of [x, x + w]) hairline(ctx, p.hairline, lx, y + BAR, lx, y + BAR + h);
    });
  };
};
