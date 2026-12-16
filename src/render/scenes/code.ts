import type { SKRSContext2D } from "@napi-rs/canvas";
import {
  dedent,
  drawPanelView,
  focusCamera,
  highlightRows,
  mixCamera,
  overviewCamera,
  renderCodePanel,
  type View,
} from "../code-panel.ts";
import { drawHeadline, hairline } from "../frame.ts";
import { drawMono, fitPath } from "../text.ts";
import { LAYOUT as L } from "../theme.ts";
import type { TimedScene } from "../timeline.ts";
import type { PrepareScene } from "./types.ts";

const BAR_H = 52;
const MOVE = 0.7;
/** The viewer sees the whole hunk this long before the first zoom. */
const SETTLE = 0.9;

/**
 * When the camera moves to each focus range. With one range per sentence it moves as each
 * sentence starts; otherwise the ranges share the spoken time evenly.
 */
export function focusTimes(timed: TimedScene): number[] {
  const n = timed.scene.focus.length;
  const starts = timed.captions.map((c) => c.start);
  if (n === starts.length) return starts.map((s, i) => (i === 0 ? Math.max(s, SETTLE) : s - 0.15));
  const end = timed.captions.at(-1)?.end ?? timed.duration;
  const step = Math.max(0.1, (end - SETTLE) / Math.max(1, n));
  return Array.from({ length: n }, (_, i) => SETTLE + i * step);
}

export const prepareCode: PrepareScene = async ({ timed, ctx: pr, shown, palette: p }) => {
  const { scene } = timed;
  const s = shown.shown.get(scene.hunk);
  if (!s) throw new Error(`Scene shows ${scene.hunk}, which is not in the prompt`);
  const file = pr.files.find((f) => f.path === s.hunk.file);
  const rows = dedent(s.rows);
  const view: View = { x: L.x + 1, y: L.contentY + BAR_H, w: L.w - 2, h: L.contentH - BAR_H - 1 };
  const panel = renderCodePanel(
    rows,
    await highlightRows(rows, file?.language ?? "text", p),
    view.w,
    p,
  );
  const cams = [
    overviewCamera(panel, view),
    ...scene.focus.map((f) => focusCamera(panel, view, f.from - 1, f.to - 1)),
  ];
  const times = focusTimes(timed);
  const section = s.hunk.header.replace(/^@@.*?@@\s*/, "");

  const camera = (t: number) => {
    const k = times.findLastIndex((x) => t >= x);
    const here = cams[k + 1] ?? cams[0];
    const before = cams[k] ?? cams[0];
    if (!here || !before) throw new Error("no camera");
    return k < 0 ? before : mixCamera(before, here, (t - (times[k] ?? 0)) / MOVE);
  };

  return (ctx: SKRSContext2D, t: number) => {
    drawHeadline(ctx, p, scene, { y: L.headlineY, size: 54, minSize: 36 });
    const { x, w } = L;
    const y = L.contentY;
    ctx.fillStyle = p.panel;
    ctx.fillRect(x, y, w, L.contentH);
    drawPanelView(ctx, panel, view, camera(t), p);
    for (const ly of [y, y + BAR_H, y + L.contentH]) hairline(ctx, p.hairline, x, ly, x + w, ly);
    for (const lx of [x, x + w]) hairline(ctx, p.hairline, lx, y, lx, y + L.contentH + 1);

    const mid = y + BAR_H / 2;
    const path = fitPath(ctx, s.hunk.file, 1000, 20);
    const cut = path.lastIndexOf("/") + 1;
    const dw = drawMono(ctx, path.slice(0, cut), x + 20, mid, p.dim, { size: 20 });
    const fw = drawMono(ctx, path.slice(cut), x + 20 + dw, mid, p.fg, { size: 20, weight: 500 });
    let right = x + w - 20;
    right -=
      drawMono(ctx, `−${s.hunk.deletions}`, right, mid, s.hunk.deletions ? p.delFg : p.dim, {
        size: 20,
        align: "right",
      }) + 14;
    right -=
      drawMono(ctx, `+${s.hunk.additions}`, right, mid, s.hunk.additions ? p.addFg : p.dim, {
        size: 20,
        align: "right",
      }) + 28;
    const room = right - (x + 20 + dw + fw + 40);
    if (section && room > 160) {
      const max = Math.floor(room / 11);
      drawMono(
        ctx,
        section.length > max ? `${section.slice(0, max - 1)}…` : section,
        right,
        mid,
        p.dim,
        {
          size: 17,
          align: "right",
        },
      );
    }
  };
};
