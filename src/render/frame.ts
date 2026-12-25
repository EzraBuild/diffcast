import { type Canvas, createCanvas, type SKRSContext2D } from "@napi-rs/canvas";
import type { StoryScene } from "./story.ts";
import { clampLines, drawMono, drawRich, layoutRich, phrase, type TextStyle } from "./text.ts";
import { font, LAYOUT as L, type Palette, VIDEO } from "./theme.ts";
import type { TimedScene, Timeline } from "./timeline.ts";

const W = VIDEO.width;
const H = VIDEO.height;

const TAB_LABELS: Record<StoryScene["type"], string> = {
  intro: "WHAT",
  overview: "FILES",
  code: "CODE",
  diagram: "FLOW",
  ui: "PAGE",
  risks: "RISKS",
  test: "TEST",
};
const pad = (n: number) => String(n).padStart(2, "0");

/** A crisp 1px line. */
export function hairline(
  ctx: SKRSContext2D,
  color: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): void {
  ctx.fillStyle = color;
  if (y1 === y2) ctx.fillRect(x1, y1, x2 - x1, 1);
  else ctx.fillRect(x1, y1, 1, y2 - y1);
}

function crosshair(ctx: SKRSContext2D, color: string, x: number, y: number): void {
  hairline(ctx, color, x - 6, y, x + 7, y);
  hairline(ctx, color, x, y - 6, x, y + 7);
}

export interface FrameInfo {
  repo: string;
  number: number;
}

/** Rails, header with numbered chapter tabs, and the caption band: the same in every scene. */
export class Frame {
  private readonly p: Palette;
  private readonly timeline: Timeline;
  private readonly base: Canvas;
  private readonly tabX: number;
  private readonly tabW: number;

  constructor(p: Palette, timeline: Timeline, info: FrameInfo) {
    this.p = p;
    this.timeline = timeline;
    const n = timeline.scenes.length;
    this.tabW = Math.min(168, Math.floor(1240 / n));
    this.tabX = L.railR - this.tabW * n;
    this.base = createCanvas(W, H);
    const ctx = this.base.getContext("2d");
    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, W, H);
    for (const x of [L.railL, L.railR]) hairline(ctx, p.hairline, x, 0, x, H);
    for (const y of [L.headerH, L.captionY]) hairline(ctx, p.hairline, 0, y, W, y);
    for (let i = 0; i < n; i++) {
      const x = this.tabX + i * this.tabW;
      hairline(ctx, p.hairline, x, 0, x, L.headerH);
    }
    for (const x of [L.railL, L.railR])
      for (const y of [L.headerH, L.captionY]) crosshair(ctx, p.tick, x, y);

    const mid = L.headerH / 2;
    ctx.fillStyle = p.accent;
    ctx.fillRect(L.x, mid - 6, 12, 12);
    const room = this.tabX - L.x - 52;
    const number = ` #${info.number}`;
    let repo = info.repo;
    const fits = (s: string) => {
      ctx.font = font(500, 20, "mono");
      return ctx.measureText(s + number).width <= room;
    };
    if (!fits(repo)) repo = repo.split("/").pop() ?? repo;
    // Only a name that still doesn't fit is cut, and then it says so.
    if (!fits(repo)) {
      while (repo.length > 3 && !fits(`${repo}…`)) repo = repo.slice(0, -1);
      repo = `${repo}…`;
    }
    const w = drawMono(ctx, repo, L.x + 28, mid, p.fg, { size: 20, weight: 500 });
    drawMono(ctx, number, L.x + 28 + w, mid, p.dim, { size: 20 });
  }

  /** Draws the background, the tabs and how far into the chapter we are. */
  drawBase(ctx: SKRSContext2D, index: number, t: number): void {
    ctx.drawImage(this.base, 0, 0);
    const mid = L.headerH / 2;
    this.timeline.scenes.forEach((s, i) => {
      const x = this.tabX + i * this.tabW;
      const active = i === index;
      const label = TAB_LABELS[s.scene.type];
      const size = this.tabW < 130 ? 15 : 17;
      const numW = drawMono(ctx, pad(i + 1), x + 16, mid, active ? this.p.accent : this.p.dim, {
        size,
      });
      drawMono(ctx, label, x + 16 + numW + 8, mid, active ? this.p.fg : this.p.dim, {
        size,
        weight: 500,
      });
      const done = i < index ? 1 : active ? Math.min(1, t / s.duration) : 0;
      if (done > 0) {
        ctx.fillStyle = active ? this.p.accent : this.p.tick;
        ctx.fillRect(x + 1, L.headerH - 2, (this.tabW - 1) * done, 2);
      }
    });
  }

  /** The sentence being spoken. It stays up through the short pause after it. */
  drawCaption(ctx: SKRSContext2D, timed: TimedScene, t: number): void {
    const next = timed.captions.findIndex((c) => t < c.start - 0.05);
    const at = next === -1 ? timed.captions.length - 1 : Math.max(0, next - 1);
    const caption = timed.captions[at];
    if (!caption) return;
    const style: TextStyle = { size: 38, weight: 500, color: this.p.fg, tracking: -0.015 };
    let lines = layoutRich(ctx, caption.text, L.w, style);
    if (lines.length > 2) {
      style.size = 32;
      lines = clampLines(layoutRich(ctx, caption.text, L.w, style), 3);
    }
    const lh = style.size * 1.36;
    const mid = (L.captionY + H) / 2;
    const y = mid - ((lines.length - 1) * lh) / 2 + style.size * 0.35;
    drawRich(ctx, lines, L.x, y, lh, style);
  }
}

/** Two-tone headline: the title in full colour, then the second phrase dimmed. */
export function drawHeadline(
  ctx: SKRSContext2D,
  p: Palette,
  scene: StoryScene,
  opts: { y: number; size: number; minSize: number },
): void {
  const title = phrase(scene.title);
  const sub = phrase(scene.subtitle);
  for (let size = opts.size; ; size -= 2) {
    const a: TextStyle = { size, weight: 600, color: p.fg, tracking: -0.035 };
    const b: TextStyle = { ...a, color: p.dim };
    const first = layoutRich(ctx, title, 10_000, a)[0];
    const second = layoutRich(ctx, sub, 10_000, b)[0];
    const gap = first && second ? size * 0.28 : 0;
    const width = (first?.width ?? 0) + gap + (second?.width ?? 0);
    if (width > L.w && size > opts.minSize) continue;
    // Still too wide at the smallest size: cut the title with an ellipsis.
    const fitted =
      first && first.width > L.w
        ? clampLines(layoutRich(ctx, title, L.w - size * 0.8, a), 1)[0]
        : first;
    if (fitted) drawRich(ctx, [fitted], L.x, opts.y, 0, a);
    // At the smallest size a long subtitle is dropped rather than run off the screen.
    if (second && width <= L.w)
      drawRich(ctx, [second], L.x + (first?.width ?? 0) + gap, opts.y, 0, b);
    return;
  }
}

export const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
export const easeOut = (t: number) => 1 - (1 - clamp01(t)) ** 3;
