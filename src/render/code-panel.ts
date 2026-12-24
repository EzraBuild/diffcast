import { type Canvas, createCanvas, type SKRSContext2D } from "@napi-rs/canvas";
import { createHighlighter, type Highlighter } from "shiki";
import type { HunkLine } from "../context/types.ts";
import { FONTS, type Palette } from "./theme.ts";

export interface Token {
  text: string;
  color: string;
}

const CODE_PX = 22;
export const ROW_H = 34;
const NUM_W = 62;
const SIGN_W = 30;
const PAD = 20;
/** Drawn larger than shown, so zoomed code stays sharp. */
const SCALE = 2;
const MAX_ZOOM = 1.5;
const MIN_ZOOM = 0.72;
/** Width of the fade over rows that run past the right edge. */
const FADE = 90;
/** Rows are cut here; the panel fades out before it. */
const MAX_COLS = 220;

let highlighter: Promise<Highlighter> | undefined;

/** Highlights a hunk. Old and new rows are tokenised separately so each is valid code. */
export async function highlightRows(
  rows: HunkLine[],
  lang: string,
  p: Palette,
): Promise<Token[][]> {
  highlighter ??= createHighlighter({
    themes: ["github-dark-default", "github-light-default"],
    langs: [],
  });
  const hl = await highlighter;
  let use = "text";
  try {
    if (!hl.getLoadedLanguages().includes(lang)) await hl.loadLanguage(lang as never);
    use = lang;
  } catch {
    // Not a language Shiki knows: plain text is still readable.
  }
  const tokens: Token[][] = rows.map(() => []);
  for (const side of ["del", "add"] as const) {
    const idx = rows.flatMap((r, i) => (r.kind === side || r.kind === "ctx" ? [i] : []));
    const code = idx.map((i) => rows[i]?.text ?? "").join("\n");
    const out = hl.codeToTokens(code, { lang: use as never, theme: p.shiki }).tokens;
    idx.forEach((row, k) => {
      tokens[row] = (out[k] ?? []).map((t) => ({ text: t.content, color: t.color ?? p.fg }));
    });
  }
  return tokens;
}

/** Tabs become two spaces, and indentation shared by every row is removed. */
export function dedent(rows: HunkLine[]): HunkLine[] {
  const flat = rows.map((r) => ({ ...r, text: r.text.replaceAll("\t", "  ").trimEnd() }));
  const filled = flat.filter((r) => r.text !== "");
  const indent = Math.min(...filled.map((r) => r.text.length - r.text.trimStart().length));
  return Number.isFinite(indent) && indent > 0
    ? flat.map((r) => ({ ...r, text: r.text.slice(indent) }))
    : flat;
}

export interface CodePanel {
  canvas: Canvas;
  rows: number;
  /** Right edge of the code on each row, in unscaled pixels. */
  widths: number[];
}

/** Draws the whole hunk once; each frame then only crops and scales it. */
export function renderCodePanel(rows: HunkLine[], tokens: Token[][], width: number, p: Palette) {
  const probe = createCanvas(8, 8).getContext("2d");
  probe.font = `400 ${CODE_PX}px "${FONTS.mono}"`;
  const charW = probe.measureText("0").width;
  // Wide enough for the longest line number: 10000 and up don't fit the default.
  const digits = Math.max(
    1,
    ...rows.map((r) => String(Math.max(r.oldNo ?? 0, r.newNo ?? 0)).length),
  );
  const numW = Math.max(NUM_W, Math.ceil(digits * charW) + 24);
  const codeX = PAD + numW * 2 + SIGN_W;
  // Each piece is measured: Chinese, Japanese and emoji are wider than a "0".
  const pieces = rows.map((_, i) => {
    let col = 0;
    let x = codeX;
    return (tokens[i] ?? []).map((t) => {
      const text = t.text.slice(0, Math.max(0, MAX_COLS - col));
      col += t.text.length;
      const at = x;
      x += text ? probe.measureText(text).width : 0;
      return { text, color: t.color, x: at };
    });
  });
  const widths = rows.map((r, i) => {
    const last = pieces[i]?.at(-1);
    const measured = last ? last.x + probe.measureText(last.text).width : codeX;
    return r.text ? Math.max(measured, codeX) : codeX;
  });
  // Wide enough to fill the view when zoomed all the way out.
  const w = Math.ceil(Math.max(width / MIN_ZOOM, ...widths) + PAD);
  const h = rows.length * ROW_H;
  const canvas = createCanvas(w * SCALE, h * SCALE);
  const ctx = canvas.getContext("2d");
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = p.panel;
  ctx.fillRect(0, 0, w, h);
  ctx.textBaseline = "middle";
  ctx.font = `400 ${CODE_PX}px "${FONTS.mono}"`;
  rows.forEach((row, i) => {
    const y = i * ROW_H + ROW_H / 2 + 1;
    if (row.kind !== "ctx") {
      ctx.fillStyle = row.kind === "add" ? p.addBg : p.delBg;
      ctx.fillRect(0, i * ROW_H, w, ROW_H);
    }
    ctx.fillStyle = p.dim;
    ctx.textAlign = "right";
    if (row.oldNo !== undefined) ctx.fillText(String(row.oldNo), PAD + numW - 12, y);
    if (row.newNo !== undefined) ctx.fillText(String(row.newNo), PAD + numW * 2 - 12, y);
    ctx.textAlign = "left";
    if (row.kind !== "ctx") {
      // The sign says what the colour says, for viewers who can't tell red from green.
      ctx.fillStyle = row.kind === "add" ? p.addFg : p.delFg;
      ctx.fillText(row.kind === "add" ? "+" : "−", PAD + numW * 2, y);
    }
    for (const piece of pieces[i] ?? []) {
      if (!piece.text) continue;
      ctx.fillStyle = piece.color;
      ctx.fillText(piece.text, piece.x, y);
    }
  });
  return { canvas, rows: rows.length, widths } satisfies CodePanel;
}

export interface Camera {
  /** Vertical centre of the view, in unscaled panel pixels. */
  y: number;
  zoom: number;
  /** Rows kept bright, 0-based and fractional while moving. */
  from: number;
  to: number;
  /** How strongly the other rows are dimmed, 0 to 1. */
  dim: number;
}

export interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Zoom at which rows `from`..`to` fit the view in both directions. */
function zoomFor(panel: CodePanel, view: View, from: number, to: number, max: number): number {
  // Leaves room for the fade at the right edge, so it never covers these rows.
  const widest = Math.max(...panel.widths.slice(from, to + 1)) + FADE;
  const byWidth = view.w / widest;
  const byHeight = view.h / ((to - from + 1) * ROW_H);
  return Math.max(MIN_ZOOM, Math.min(max, byWidth, byHeight));
}

/** The whole hunk, or as much of its top as fits at a readable size. */
export function overviewCamera(panel: CodePanel, view: View): Camera {
  const zoom = zoomFor(panel, view, 0, panel.rows - 1, 1.15);
  return { y: view.h / zoom / 2, zoom, from: 0, to: panel.rows - 1, dim: 0 };
}

/** Frames rows `from`..`to` (0-based, inclusive) with a little context around them. */
export function focusCamera(panel: CodePanel, view: View, from: number, to: number): Camera {
  const tight = zoomFor(panel, view, from, to, MAX_ZOOM);
  const roomy = view.h / ((to - from + 1 + 3) * ROW_H);
  const zoom = Math.max(MIN_ZOOM, Math.min(tight, Math.max(roomy, 1)));
  return { y: ((from + to + 1) / 2) * ROW_H, zoom, from, to, dim: 1 };
}

export function mixCamera(a: Camera, b: Camera, t: number): Camera {
  const c = Math.max(0, Math.min(1, t));
  const e = c < 0.5 ? 4 * c ** 3 : 1 - (-2 * c + 2) ** 3 / 2;
  const mix = (x: number, y: number) => x + (y - x) * e;
  return {
    y: mix(a.y, b.y),
    zoom: mix(a.zoom, b.zoom),
    from: mix(a.from, b.from),
    to: mix(a.to, b.to),
    dim: mix(a.dim, b.dim),
  };
}

/** Crops and scales the panel into the view. */
export function drawPanelView(
  ctx: SKRSContext2D,
  panel: CodePanel,
  view: View,
  cam: Camera,
  p: Palette,
): void {
  const contentH = panel.rows * ROW_H;
  const sw = Math.min(view.w / cam.zoom, panel.canvas.width / SCALE);
  const sh = view.h / cam.zoom;
  // Stay inside the hunk; a short one sits at the top.
  const sy = Math.max(0, Math.min(Math.max(0, contentH - sh), cam.y - sh / 2));
  const shown = Math.min(sh, contentH - sy);
  ctx.save();
  ctx.beginPath();
  ctx.rect(view.x, view.y, view.w, view.h);
  ctx.clip();
  ctx.fillStyle = p.panel;
  ctx.fillRect(view.x, view.y, view.w, view.h);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    panel.canvas,
    0,
    sy * SCALE,
    sw * SCALE,
    shown * SCALE,
    view.x,
    view.y,
    sw * cam.zoom,
    shown * cam.zoom,
  );
  const top = view.y + (cam.from * ROW_H - sy) * cam.zoom;
  const bottom = view.y + ((cam.to + 1) * ROW_H - sy) * cam.zoom;
  const end = view.y + shown * cam.zoom;
  if (cam.dim > 0.01) {
    const alpha = ctx.globalAlpha;
    ctx.globalAlpha = alpha * cam.dim;
    ctx.fillStyle = p.veil;
    if (top > view.y) ctx.fillRect(view.x, view.y, view.w, top - view.y);
    if (bottom < end) ctx.fillRect(view.x, bottom, view.w, end - bottom);
    ctx.fillStyle = p.accent;
    ctx.fillRect(view.x, Math.max(view.y, top), 4, Math.min(end, bottom) - Math.max(view.y, top));
    ctx.globalAlpha = alpha;
  }
  // Long rows fade out at the edge, so a cut line never looks like the whole line.
  const first = Math.max(0, Math.floor(sy / ROW_H));
  const last = Math.ceil((sy + shown) / ROW_H);
  if (Math.max(0, ...panel.widths.slice(first, last)) * cam.zoom > view.w) {
    const g = ctx.createLinearGradient(view.x + view.w - FADE, 0, view.x + view.w, 0);
    g.addColorStop(0, `${p.panel}00`);
    g.addColorStop(1, p.panel);
    ctx.fillStyle = g;
    ctx.fillRect(view.x + view.w - FADE, view.y, FADE, view.h);
  }
  ctx.restore();
}
