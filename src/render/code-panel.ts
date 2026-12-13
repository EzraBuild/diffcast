import { type Canvas, createCanvas, type SKRSContext2D } from "@napi-rs/canvas";
import { createHighlighter, type Highlighter } from "shiki";
import { COLORS, FONTS } from "./theme.ts";

export type DiffLineKind = "add" | "del" | "ctx";

export interface DiffLine {
  kind: DiffLineKind;
  text: string;
  oldNo?: number;
  newNo?: number;
}

export interface Token {
  text: string;
  color: string;
}

export const CODE_FONT_PX = 22;
export const LINE_H = 34;
const NUM_W = 64;
const SIGN_W = 28;
const PAD_X = 24;
/** Supersampling factor, so zoomed code stays sharp. */
export const PANEL_SCALE = 2;
const SHIKI_THEME = "github-dark-default";

let highlighter: Promise<Highlighter> | undefined;

function getHighlighter(): Promise<Highlighter> {
  highlighter ??= createHighlighter({ themes: [SHIKI_THEME], langs: [] });
  return highlighter;
}

/** Highlights each diff line. Unknown languages fall back to plain text. */
export async function highlightLines(lines: DiffLine[], lang: string): Promise<Token[][]> {
  const hl = await getHighlighter();
  let useLang = "text";
  try {
    if (!hl.getLoadedLanguages().includes(lang)) await hl.loadLanguage(lang as never);
    useLang = lang;
  } catch {
    useLang = "text";
  }
  const { tokens } = hl.codeToTokens(lines.map((l) => l.text).join("\n"), {
    lang: useLang as never,
    theme: SHIKI_THEME,
  });
  return lines.map((_, i) =>
    (tokens[i] ?? []).map((t) => ({ text: t.content, color: t.color ?? COLORS.fg })),
  );
}

/** Draws the whole diff once, supersampled, so each frame only crops and scales it. */
export function renderCodePanel(lines: DiffLine[], tokens: Token[][], width: number): Canvas {
  const height = Math.max(lines.length * LINE_H + LINE_H, LINE_H * 4);
  const canvas = createCanvas(width * PANEL_SCALE, height * PANEL_SCALE);
  const ctx = canvas.getContext("2d");
  ctx.scale(PANEL_SCALE, PANEL_SCALE);
  ctx.fillStyle = COLORS.panel;
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = "middle";
  ctx.font = `400 ${CODE_FONT_PX}px "${FONTS.mono}"`;
  const codeX = PAD_X + NUM_W * 2 + SIGN_W;

  lines.forEach((line, i) => {
    const y = i * LINE_H + LINE_H / 2;
    if (line.kind !== "ctx") {
      ctx.fillStyle = line.kind === "add" ? COLORS.addBg : COLORS.delBg;
      ctx.fillRect(0, i * LINE_H, width, LINE_H);
    }
    ctx.fillStyle = COLORS.dim;
    ctx.textAlign = "right";
    if (line.oldNo !== undefined) ctx.fillText(String(line.oldNo), PAD_X + NUM_W - 12, y);
    if (line.newNo !== undefined) ctx.fillText(String(line.newNo), PAD_X + NUM_W * 2 - 12, y);
    ctx.textAlign = "left";
    if (line.kind !== "ctx") {
      ctx.fillStyle = line.kind === "add" ? COLORS.addFg : COLORS.delFg;
      ctx.fillText(line.kind === "add" ? "+" : "-", PAD_X + NUM_W * 2 + 4, y);
    }
    drawTokens(ctx, tokens[i] ?? [], codeX, y);
  });
  return canvas;
}

function drawTokens(ctx: SKRSContext2D, tokens: Token[], x: number, y: number): void {
  let cx = x;
  for (const t of tokens) {
    const text = t.text.replace(/\t/g, "  ");
    ctx.fillStyle = t.color;
    ctx.fillText(text, cx, y);
    cx += ctx.measureText(text).width;
  }
}

export interface Camera {
  /** Vertical centre of the view, in unscaled panel pixels. */
  centerY: number;
  zoom: number;
  /** Lines kept bright; the rest are dimmed by `focus` (0 to 1). */
  focusFrom: number;
  focusTo: number;
  focus: number;
}

/** Camera that frames lines `from`..`to` (inclusive, 0-based) inside a view of `viewH` pixels. */
export function cameraFor(from: number, to: number, viewH: number, maxZoom = 1.5): Camera {
  const rows = to - from + 1 + 4;
  const zoom = Math.max(1, Math.min(maxZoom, viewH / (rows * LINE_H)));
  return { centerY: ((from + to + 1) / 2) * LINE_H, zoom, focusFrom: from, focusTo: to, focus: 1 };
}

export function lerpCamera(a: Camera, b: Camera, t: number): Camera {
  const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  const mix = (x: number, y: number) => x + (y - x) * e;
  return {
    centerY: mix(a.centerY, b.centerY),
    zoom: mix(a.zoom, b.zoom),
    focusFrom: e < 0.5 ? a.focusFrom : b.focusFrom,
    focusTo: e < 0.5 ? a.focusTo : b.focusTo,
    focus: mix(a.focus, b.focus),
  };
}

/** Crops and scales the pre-rendered panel into the view rectangle. */
export function drawPanelView(
  ctx: SKRSContext2D,
  panel: Canvas,
  view: { x: number; y: number; w: number; h: number },
  cam: Camera,
): void {
  const contentH = panel.height / PANEL_SCALE;
  const sw = view.w / cam.zoom;
  const sh = view.h / cam.zoom;
  const sy = Math.max(0, Math.min(Math.max(0, contentH - sh), cam.centerY - sh / 2));
  const visibleH = Math.min(sh, contentH - sy);
  ctx.save();
  ctx.beginPath();
  ctx.rect(view.x, view.y, view.w, view.h);
  ctx.clip();
  ctx.fillStyle = COLORS.panel;
  ctx.fillRect(view.x, view.y, view.w, view.h);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    panel,
    0,
    sy * PANEL_SCALE,
    sw * PANEL_SCALE,
    visibleH * PANEL_SCALE,
    view.x,
    view.y,
    view.w,
    visibleH * cam.zoom,
  );
  if (cam.focus > 0.01) {
    ctx.globalAlpha = cam.focus;
    ctx.fillStyle = COLORS.focusDim;
    const top = view.y + (cam.focusFrom * LINE_H - sy) * cam.zoom;
    const bottom = view.y + ((cam.focusTo + 1) * LINE_H - sy) * cam.zoom;
    if (top > view.y) ctx.fillRect(view.x, view.y, view.w, top - view.y);
    if (bottom < view.y + view.h) ctx.fillRect(view.x, bottom, view.w, view.y + view.h - bottom);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = COLORS.accent;
    ctx.lineWidth = 2;
    ctx.globalAlpha = cam.focus;
    ctx.beginPath();
    ctx.moveTo(view.x + 1, Math.max(view.y, top));
    ctx.lineTo(view.x + 1, Math.min(view.y + view.h, bottom));
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}
