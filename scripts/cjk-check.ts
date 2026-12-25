/**
 * Checks that Chinese, Japanese and Korean text draws as real glyphs, not boxes. On a
 * machine without a CJK font (like GitHub's Ubuntu runner) this downloads the pinned
 * font, the way a video would. Exits 1 if any character is still a box.
 *
 *   node scripts/cjk-check.ts [out-folder]
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { cjkChars, cjkFont, registerFonts, systemDraws } from "../src/render/fonts.ts";
import { FONTS, font } from "../src/render/theme.ts";

const outDir = process.argv[2] ?? "out/bench";
const lines = [
  "fail('用户名不能为空，请重新输入');",
  "const label = 'ログインしてください';",
  "throw new Error('로그인이 필요합니다');",
];
const chars = cjkChars(lines);
registerFonts();
const systemHadFont = systemDraws(chars);
const t0 = performance.now();
const res = await cjkFont(lines, console.log);
const seconds = Number(((performance.now() - t0) / 1000).toFixed(1));
registerFonts(res.paths);

const canvas = createCanvas(64, 64);
const ctx = canvas.getContext("2d");
const shape = (c: string, f: string) => {
  ctx.clearRect(0, 0, 64, 64);
  ctx.font = f;
  ctx.fillStyle = "#000";
  ctx.fillText(c, 4, 48);
  return Buffer.from(canvas.data()).toString("base64");
};
const list = font(400, 40, "mono");
const box = shape("\u0378", list);
const boxes = chars.filter((c) => shape(c, list) === box);
// When the font was downloaded, it is the one drawing, not some other fallback.
const notNoto = res.paths.length
  ? chars.filter((c) => shape(c, list) !== shape(c, `400 40px "${FONTS.cjk}"`))
  : [];

const sample = createCanvas(900, 200);
const s = sample.getContext("2d");
s.fillStyle = "#050505";
s.fillRect(0, 0, 900, 200);
s.fillStyle = "#ffffff";
s.font = font(400, 28, "mono");
for (const [i, line] of lines.entries()) s.fillText(line, 24, 56 + i * 52);
await mkdir(outDir, { recursive: true });
await writeFile(join(outDir, "cjk.png"), await sample.encode("png"));

const report = {
  chars: chars.length,
  systemHadFont,
  downloaded: res.paths.length > 0,
  seconds,
  problem: res.problem ?? null,
  boxes,
  drawnByAnotherFont: notNoto,
  /** For information: whether this machine draws emoji, which no font here covers. */
  emojiDrawn: systemDraws(["🚀", "✅", "🐛"]),
};
console.log(JSON.stringify(report, null, 2));
await writeFile(join(outDir, "cjk.json"), `${JSON.stringify(report, null, 2)}\n`);
if (boxes.length || notNoto.length || res.problem) process.exit(1);
