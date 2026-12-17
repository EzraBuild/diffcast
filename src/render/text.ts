import type { SKRSContext2D } from "@napi-rs/canvas";
import { FONTS } from "./theme.ts";

export interface TextStyle {
  size: number;
  weight?: 400 | 500 | 600;
  color: string;
  /** Colour of `backticked` names; defaults to `color`. */
  codeColor?: string;
  /** Letter spacing as a share of the size. Headlines use about -0.035. */
  tracking?: number;
}

interface Segment {
  text: string;
  code: boolean;
  x: number;
}

export interface RichLine {
  segments: Segment[];
  width: number;
}

// Pictographs, flags, and the joiners and variation marks between them.
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u200D|\uFE0F/gu;

/** The video has no emoji font, so emoji (and :shortcodes:) are dropped from titles. */
export const plainText = (s: string) =>
  s
    .replace(EMOJI, "")
    .replace(/(^|\s):[a-z0-9_+-]+:(?=\s|$)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

/**
 * A headline phrase as a sentence: capital first letter and a full stop. Names keep their
 * own case, so "checkLogin runs first" is left alone.
 */
export function phrase(s: string): string {
  const text = plainText(s);
  if (!text) return "";
  // An address is not a sentence.
  if (/^\/\S*$/.test(text)) return text;
  const first = text.split(" ")[0] ?? "";
  const word = /^[a-z][a-z'-]*[,:]?$/.test(first);
  const cased = word ? text[0]?.toUpperCase() + text.slice(1) : text;
  return /[.!?…]$/.test(cased) ? cased : `${cased}.`;
}

/** Geist Mono looks larger than Geist at the same size, so code is set a little smaller. */
const CODE_SCALE = 0.9;

export function setFont(ctx: SKRSContext2D, style: TextStyle, code = false): void {
  const size = code ? style.size * CODE_SCALE : style.size;
  const weight = code ? Math.min(500, style.weight ?? 400) : (style.weight ?? 400);
  ctx.font = `${weight} ${size}px "${code ? FONTS.mono : FONTS.sans}"`;
  ctx.letterSpacing = `${code ? size * -0.02 : size * (style.tracking ?? 0)}px`;
}

const measure = (ctx: SKRSContext2D, text: string, style: TextStyle, code: boolean) => {
  setFont(ctx, style, code);
  return ctx.measureText(text).width;
};

/** Wraps text with `code` spans. Words longer than a line are broken instead of cut. */
export function layoutRich(
  ctx: SKRSContext2D,
  text: string,
  maxWidth: number,
  style: TextStyle,
): RichLine[] {
  const words: Array<{ text: string; code: boolean; glue: boolean }> = [];
  let spaced = true;
  for (const [i, part] of text.split("`").entries()) {
    for (const token of part.split(/(\s+)/)) {
      if (token === "") continue;
      if (token.trim() === "") spaced = true;
      else {
        // No space in the source means none on screen: "`foo`," keeps its comma attached.
        words.push({ text: token, code: i % 2 === 1, glue: !spaced });
        spaced = false;
      }
    }
  }
  const space = measure(ctx, " ", style, false);
  const lines: RichLine[] = [];
  let line: RichLine = { segments: [], width: 0 };
  const push = () => {
    if (line.segments.length) lines.push(line);
    line = { segments: [], width: 0 };
  };
  for (const word of words) {
    let rest = word.text;
    let glue = word.glue;
    while (rest) {
      const w = measure(ctx, rest, style, word.code);
      const gap = line.segments.length && !glue ? space : 0;
      if (line.width + gap + w <= maxWidth) {
        line.segments.push({ text: rest, code: word.code, x: line.width + gap });
        line.width += gap + w;
        break;
      }
      if (line.segments.length) {
        push();
        glue = false;
        continue;
      }
      let n = rest.length - 1;
      while (n > 1 && measure(ctx, rest.slice(0, n), style, word.code) > maxWidth) n--;
      const head = rest.slice(0, n);
      line.segments.push({ text: head, code: word.code, x: 0 });
      line.width = measure(ctx, head, style, word.code);
      rest = rest.slice(n);
      push();
    }
  }
  push();
  return lines;
}

export function drawRich(
  ctx: SKRSContext2D,
  lines: RichLine[],
  x: number,
  y: number,
  lineHeight: number,
  style: TextStyle,
): void {
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  for (const [i, line] of lines.entries()) {
    for (const s of line.segments) {
      setFont(ctx, style, s.code);
      ctx.fillStyle = s.code ? (style.codeColor ?? style.color) : style.color;
      ctx.fillText(s.text, x + s.x, y + i * lineHeight);
    }
  }
  ctx.letterSpacing = "0px";
}

/** Keeps the first `max` lines, ending the last with an ellipsis when text was cut. */
export function clampLines(lines: RichLine[], max: number): RichLine[] {
  if (lines.length <= max) return lines;
  const kept = lines.slice(0, max);
  const last = kept.at(-1)?.segments.at(-1);
  if (last) last.text = `${last.text.replace(/[\s.,;:]+$/, "")}…`;
  return kept;
}

export interface LabelOptions {
  size?: number;
  align?: "left" | "right" | "center";
  weight?: 400 | 500;
}

/** Small mono text, vertically centred on `y`. Returns its width. */
export function drawMono(
  ctx: SKRSContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  { size = 18, align = "left", weight = 400 }: LabelOptions = {},
): number {
  ctx.font = `${weight} ${size}px "${FONTS.mono}"`;
  ctx.letterSpacing = "0px";
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  const width = ctx.measureText(text).width;
  ctx.textAlign = "left";
  return width;
}

/** Shortens a path from the left so the file name stays visible: "…/auth/login.ts". */
export function fitPath(ctx: SKRSContext2D, path: string, maxWidth: number, size = 18): string {
  ctx.font = `400 ${size}px "${FONTS.mono}"`;
  ctx.letterSpacing = "0px";
  if (ctx.measureText(path).width <= maxWidth) return path;
  const parts = path.split("/");
  while (parts.length > 1) {
    parts.shift();
    const short = `…/${parts.join("/")}`;
    if (ctx.measureText(short).width <= maxWidth) return short;
  }
  let name = parts[0] ?? path;
  while (name.length > 4 && ctx.measureText(`…${name}`).width > maxWidth) name = name.slice(1);
  return `…${name}`;
}
