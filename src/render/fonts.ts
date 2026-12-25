import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { modelCacheDir } from "../tts/kokoro.ts";
import { FONTS } from "./theme.ts";

let registered = false;
const extras = new Set<string>();

/**
 * Registers Geist and Geist Mono from assets/fonts (SIL Open Font License), and any
 * `extra` font files, such as the CJK font from `cjkFont()`.
 */
export function registerFonts(extra: readonly string[] = []): void {
  if (!registered) {
    const faces: Array<[string, string, number]> = [
      ["Geist-Regular.ttf", FONTS.sans, 400],
      ["Geist-Medium.ttf", FONTS.sans, 500],
      ["Geist-SemiBold.ttf", FONTS.sans, 600],
      ["GeistMono-Regular.ttf", FONTS.mono, 400],
      ["GeistMono-Medium.ttf", FONTS.mono, 500],
    ];
    for (const [file, family, weight] of faces) {
      const path = fileURLToPath(new URL(`../../assets/fonts/${file}`, import.meta.url));
      const key = GlobalFonts.registerFromPath(path, family, { weight });
      if (!key) throw new Error(`Could not load font ${file}`);
    }
    registered = true;
  }
  for (const path of extra) {
    if (extras.has(path)) continue;
    if (!GlobalFonts.registerFromPath(path, FONTS.cjk, { weight: 400 }))
      throw new Error(`Could not load font ${path}`);
    extras.add(path);
  }
}

/** Han, kana, Hangul, and the full-width punctuation that goes with them. */
const CJK =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef]/gu;

/** The distinct Chinese, Japanese and Korean characters in `texts`. */
export function cjkChars(texts: readonly string[]): string[] {
  const found = new Set<string>();
  for (const t of texts) for (const m of t.matchAll(CJK)) found.add(m[0]);
  return [...found];
}

/**
 * Whether the fonts on this machine draw every character. A character no font has comes
 * out as the same empty box as an unassigned code point, so compare with one.
 */
export function systemDraws(chars: readonly string[]): boolean {
  registerFonts();
  const canvas = createCanvas(48, 48);
  const ctx = canvas.getContext("2d");
  const shape = (c: string) => {
    ctx.clearRect(0, 0, 48, 48);
    ctx.font = `40px "${FONTS.mono}"`;
    ctx.fillStyle = "#000";
    ctx.fillText(c, 2, 40);
    return createHash("sha1").update(canvas.data()).digest("hex");
  };
  const box = shape("\u0378");
  return chars.every((c) => shape(c) !== box);
}

/** Noto Sans Mono CJK SC (SIL Open Font License 1.1). It covers Chinese, Japanese and Korean. */
export const CJK_FONT = {
  file: "NotoSansMonoCJKsc-Regular.otf",
  url: "https://raw.githubusercontent.com/notofonts/noto-cjk/165c01b46ea533872e002e0785ff17e44f6d97d8/Sans/Mono/NotoSansMonoCJKsc-Regular.otf",
  /** Git's hash of the file at that commit, as GitHub's API reports it. */
  blob: "5ff7011ee3c76bb800e3c7ed0ed496427c3477de",
};

/**
 * Fetches a file, trying 3 times when the server or the network fails, as
 * raw.githubusercontent.com did with a 503 on 2026-12-25. A 404 is final.
 */
async function download(url: string, waitMs: number): Promise<Uint8Array> {
  for (let attempt = 1; ; attempt++) {
    let problem: Error;
    try {
      const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(60_000) });
      if (res.ok) return new Uint8Array(await res.arrayBuffer());
      problem = new Error(`HTTP ${res.status}`);
      if (res.status < 500 && res.status !== 429) throw problem;
    } catch (err) {
      problem = err instanceof Error ? err : new Error(String(err));
      if (/^HTTP [1-4]/.test(problem.message) && !problem.message.startsWith("HTTP 429"))
        throw problem;
    }
    if (attempt === 3) throw problem;
    await new Promise((ok) => setTimeout(ok, waitMs * 2 ** (attempt - 1)));
  }
}

/** The hash git gives a file, so a download can be checked against GitHub's API. */
export const gitBlobHash = (data: Uint8Array): string =>
  createHash("sha1").update(`blob ${data.length}\0`).update(data).digest("hex");

export interface FontsResult {
  /** Font files to register before drawing. */
  paths: string[];
  /** Why some characters may show as boxes. */
  problem?: string;
}

/**
 * Makes sure the video can draw the Chinese, Japanese and Korean characters in `texts`.
 * Nothing happens when there are none, or the machine's fonts draw them. Otherwise the
 * CJK font is downloaded once into the model cache. A failure costs glyphs, not the video.
 */
export async function cjkFont(
  texts: readonly string[],
  log: (line: string) => void,
  opts: {
    dir?: string;
    source?: typeof CJK_FONT;
    draws?: (chars: string[]) => boolean;
    /** First wait between tries; it doubles. */
    retryMs?: number;
  } = {},
): Promise<FontsResult> {
  const chars = cjkChars(texts);
  if (chars.length === 0) return { paths: [] };
  if ((opts.draws ?? systemDraws)(chars)) return { paths: [] };
  const source = opts.source ?? CJK_FONT;
  const dir = opts.dir ?? join(modelCacheDir(), "fonts");
  const path = join(dir, source.file);
  try {
    const kept = await readFile(path).catch(() => undefined);
    if (kept && gitBlobHash(kept) === source.blob) return { paths: [path] };
    log(`Downloading ${source.file} for ${chars.length} Chinese, Japanese or Korean characters`);
    const data = await download(source.url, opts.retryMs ?? 1000);
    if (gitBlobHash(data) !== source.blob) throw new Error("the file is not the expected one");
    await mkdir(dir, { recursive: true });
    await writeFile(`${path}.part`, data);
    await rename(`${path}.part`, path);
    return { paths: [path] };
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    return {
      paths: [],
      problem: `the font for Chinese, Japanese and Korean failed to download: ${why}`,
    };
  }
}
