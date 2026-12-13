/**
 * Spike #2: how long does a 60-second 1080p narrated video take to make?
 *
 *   node spikes/render-time.ts [--dtype q8|fp32] [--out out/spike]
 *
 * Writes video.mp4, preview.gif, narration.wav, stills and timings.json to the out folder.
 */
import { mkdir, stat, writeFile } from "node:fs/promises";
import { cpus, totalmem } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { type Canvas, createCanvas, type SKRSContext2D } from "@napi-rs/canvas";
import {
  type Camera,
  cameraFor,
  type DiffLine,
  drawPanelView,
  highlightLines,
  lerpCamera,
  renderCodePanel,
} from "../src/render/code-panel.ts";
import { FrameEncoder, runFfmpeg } from "../src/render/ffmpeg.ts";
import { registerFonts } from "../src/render/fonts.ts";
import { COLORS, FONTS, VIDEO } from "../src/render/theme.ts";
import { Kokoro, type KokoroDtype } from "../src/tts/kokoro.ts";
import { writeWav } from "../src/tts/wav.ts";

const { values } = parseArgs({
  options: {
    dtype: { type: "string", default: "q8" },
    out: { type: "string", default: "out/spike" },
    voice: { type: "string", default: "af_heart" },
  },
});
const OUT = values.out;
const DTYPE = values.dtype as KokoroDtype;

const t0 = performance.now();
const timings: Record<string, number> = {};
async function phase<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const start = performance.now();
  const result = await fn();
  timings[name] = Math.round(performance.now() - start);
  console.log(`${name}: ${(timings[name] / 1000).toFixed(1)} s`);
  return result;
}

// ---- Sample PR ---------------------------------------------------------------------------

const limiter: DiffLine[] = [
  "const WINDOW_MS = 60_000;",
  "const MAX_ATTEMPTS = 5;",
  "",
  "const attempts = new Map<string, number[]>();",
  "",
  "export function checkLogin(ip: string, now = Date.now()) {",
  "  const recent = (attempts.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);",
  "  if (recent.length >= MAX_ATTEMPTS) {",
  "    const retryAfter = Math.ceil((recent[0] + WINDOW_MS - now) / 1000);",
  "    return { allowed: false, retryAfter };",
  "  }",
  "  recent.push(now);",
  "  attempts.set(ip, recent);",
  "  return { allowed: true, retryAfter: 0 };",
  "}",
].map((text, i) => ({ kind: "add", text, newNo: i + 1 }));

const login: DiffLine[] = [
  { kind: "ctx", text: 'import { verifyPassword } from "./password";', oldNo: 1, newNo: 1 },
  { kind: "add", text: 'import { checkLogin } from "./limiter";', newNo: 2 },
  { kind: "ctx", text: "", oldNo: 2, newNo: 3 },
  { kind: "ctx", text: "export async function login(req: Request) {", oldNo: 3, newNo: 4 },
  { kind: "ctx", text: "  const { email, password } = await req.json();", oldNo: 4, newNo: 5 },
  { kind: "add", text: '  const ip = req.headers.get("x-forwarded-for") ?? "unknown";', newNo: 6 },
  { kind: "add", text: "  const gate = checkLogin(ip);", newNo: 7 },
  { kind: "add", text: "  if (!gate.allowed) {", newNo: 8 },
  { kind: "add", text: '    return new Response("Too many attempts", {', newNo: 9 },
  { kind: "add", text: "      status: 429,", newNo: 10 },
  { kind: "add", text: '      headers: { "Retry-After": String(gate.retryAfter) },', newNo: 11 },
  { kind: "add", text: "    });", newNo: 12 },
  { kind: "add", text: "  }", newNo: 13 },
  { kind: "del", text: "  const user = await db.users.find(email);", oldNo: 5 },
  { kind: "add", text: "  const user = await db.users.findByEmail(email);", newNo: 14 },
  {
    kind: "ctx",
    text: "  if (!user || !(await verifyPassword(user, password))) {",
    oldNo: 6,
    newNo: 15,
  },
  {
    kind: "ctx",
    text: '    return new Response("Invalid login", { status: 401 });',
    oldNo: 7,
    newNo: 16,
  },
  { kind: "ctx", text: "  }", oldNo: 8, newNo: 17 },
];

type SceneSpec =
  | { kind: "card"; label: string; title: string; dim: string; narration: string }
  | {
      kind: "code";
      label: string;
      file: string;
      lines: DiffLine[];
      focus: Array<[number, number]>;
      narration: string;
    };

const scenes: SceneSpec[] = [
  {
    kind: "card",
    label: "01 / What changed",
    title: "Rate limiting on login.",
    dim: "Five tries a minute per address.",
    narration:
      "This pull request adds rate limiting to the login endpoint, so repeated failed sign-ins from one address are slowed down instead of running forever.",
  },
  {
    kind: "code",
    label: "02 / How it works",
    file: "src/auth/limiter.ts",
    lines: limiter,
    focus: [
      [3, 3],
      [5, 10],
    ],
    narration:
      "A new limiter module keeps a sliding window of attempts for each IP address, in memory. It allows five attempts per minute. After that, it refuses and says how many seconds the caller must wait.",
  },
  {
    kind: "code",
    label: "03 / Where it is used",
    file: "src/auth/login.ts",
    lines: login,
    focus: [
      [5, 6],
      [7, 12],
      [13, 14],
    ],
    narration:
      "The login handler now asks the limiter first, before it checks the password. When the limit is hit, it answers with status 429 and a Retry-After header. The user lookup also moves to find by email.",
  },
  {
    kind: "card",
    label: "04 / What is risky",
    title: "Counts live in memory.",
    dim: "They reset on deploy and are not shared.",
    narration:
      "The counts live in memory, so they reset on every deploy and are not shared between instances. The address comes from the forwarded-for header, which a client can fake unless a trusted proxy sets it.",
  },
  {
    kind: "card",
    label: "05 / How to test",
    title: "Six bad passwords.",
    dim: "The sixth should get a 429.",
    narration:
      "To test it, send six wrong passwords in a row from one address. The sixth should get a 429 with a retry time.",
  },
];

// ---- TTS --------------------------------------------------------------------------------

await mkdir(OUT, { recursive: true });
registerFonts();

const tts = await phase("modelLoad", () => Kokoro.load(DTYPE));
const speech = await phase("tts", async () => {
  const parts = [];
  for (const s of scenes) parts.push(await tts.speak(s.narration, values.voice));
  return parts;
});
const sampleRate = speech[0]?.sampleRate ?? 24000;
const GAP = 0.45;
const sceneDur = speech.map((s) => s.samples.length / sampleRate + GAP * 2);
const totalSec = sceneDur.reduce((a, b) => a + b, 0);
const track = new Float32Array(Math.ceil(totalSec * sampleRate));
let cursor = 0;
speech.forEach((s, i) => {
  track.set(s.samples, Math.round((cursor + GAP) * sampleRate));
  cursor += sceneDur[i] ?? 0;
});
await writeWav(join(OUT, "narration.wav"), track, sampleRate);

// ---- Frames -----------------------------------------------------------------------------

const W = VIDEO.width;
const H = VIDEO.height;
const VIEW = { x: 160, y: 236, w: 1600, h: 640 };

function drawChrome(): Canvas {
  const c = createCanvas(W, H);
  const ctx = c.getContext("2d");
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = COLORS.grid;
  ctx.lineWidth = 1;
  for (let x = 80; x < W; x += 160) line(ctx, x + 0.5, 0, x + 0.5, H);
  for (let y = 60; y < H; y += 160) line(ctx, 0, y + 0.5, W, y + 0.5);
  ctx.strokeStyle = COLORS.tick;
  for (let x = 80; x < W; x += 160) {
    for (let y = 60; y < H; y += 160) {
      line(ctx, x - 5, y + 0.5, x + 6, y + 0.5);
      line(ctx, x + 0.5, y - 5, x + 0.5, y + 6);
    }
  }
  ctx.font = `500 18px "${FONTS.mono}"`;
  ctx.fillStyle = COLORS.muted;
  ctx.textBaseline = "middle";
  ctx.fillText("DIFFCAST", 160, 120);
  ctx.fillStyle = COLORS.dim;
  ctx.fillText("ACME/API  ·  PR #42  ·  +31 −1", 320, 120);
  return c;
}

function line(ctx: SKRSContext2D, x1: number, y1: number, x2: number, y2: number) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function label(ctx: SKRSContext2D, text: string, x: number, y: number) {
  ctx.font = `500 18px "${FONTS.mono}"`;
  ctx.fillStyle = COLORS.accent;
  ctx.textBaseline = "middle";
  ctx.fillText(text.toUpperCase(), x, y);
}

function wrap(ctx: SKRSContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width > maxW && cur) {
      lines.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Caption: the sentence being spoken, estimated by word position. */
function caption(ctx: SKRSContext2D, narration: string, progress: number) {
  const sentences = narration.match(/[^.!?]+[.!?]+/g) ?? [narration];
  const words = sentences.map((s) => s.split(/\s+/).length);
  const total = words.reduce((a, b) => a + b, 0);
  let acc = 0;
  let idx = 0;
  for (let i = 0; i < sentences.length; i++) {
    acc += (words[i] ?? 0) / total;
    if (progress <= acc) {
      idx = i;
      break;
    }
    idx = i;
  }
  ctx.font = `400 30px "${FONTS.sans}"`;
  const lines = wrap(ctx, (sentences[idx] ?? "").trim(), 1400);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.slice(0, 2).forEach((l, i) => {
    const y = 960 + i * 42 - (lines.length > 1 ? 21 : 0);
    const w = ctx.measureText(l).width;
    ctx.fillStyle = "rgba(5,5,5,0.85)";
    ctx.fillRect(W / 2 - w / 2 - 14, y - 20, w + 28, 40);
    ctx.fillStyle = COLORS.fg;
    ctx.fillText(l, W / 2, y);
  });
  ctx.textAlign = "left";
}

const chrome = drawChrome();
const panels = await phase("highlight", async () => {
  const out: Array<Canvas | null> = [];
  for (const s of scenes) {
    if (s.kind !== "code") {
      out.push(null);
      continue;
    }
    const tokens = await highlightLines(s.lines, "typescript");
    out.push(renderCodePanel(s.lines, tokens, VIEW.w));
  }
  return out;
});

const frame = createCanvas(W, H);
const ctx = frame.getContext("2d");
const sceneStart: number[] = [];
sceneDur.reduce((acc, d, i) => {
  sceneStart[i] = acc;
  return acc + d;
}, 0);

function drawScene(i: number, t: number) {
  const s = scenes[i];
  const dur = sceneDur[i] ?? 1;
  if (!s) return;
  ctx.drawImage(chrome, 0, 0);
  ctx.font = `500 18px "${FONTS.mono}"`;
  ctx.fillStyle = COLORS.dim;
  ctx.textAlign = "right";
  ctx.fillText(
    `${String(i + 1).padStart(2, "0")} / ${String(scenes.length).padStart(2, "0")}`,
    1760,
    120,
  );
  ctx.textAlign = "left";
  label(ctx, s.label, 160, 190);
  if (s.kind === "card") {
    const appear = Math.min(1, t / 0.5);
    ctx.globalAlpha = appear;
    ctx.font = `600 84px "${FONTS.sans}"`;
    ctx.fillStyle = COLORS.fg;
    ctx.textBaseline = "alphabetic";
    ctx.fillText(s.title, 160, 470 + (1 - appear) * 20);
    ctx.fillStyle = COLORS.dim;
    ctx.fillText(s.dim, 160, 580 + (1 - appear) * 20);
    ctx.globalAlpha = 1;
  } else {
    const panel = panels[i];
    if (panel) {
      ctx.strokeStyle = COLORS.hairline;
      ctx.strokeRect(VIEW.x - 0.5, VIEW.y - 44.5, VIEW.w + 1, VIEW.h + 45);
      ctx.font = `400 18px "${FONTS.mono}"`;
      ctx.fillStyle = COLORS.muted;
      ctx.textBaseline = "middle";
      ctx.fillText(s.file, VIEW.x + 20, VIEW.y - 22);
      const overview: Camera = { ...cameraFor(0, s.lines.length - 1, VIEW.h, 1), focus: 0 };
      const steps = s.focus.map(([a, b]) => cameraFor(a, b, VIEW.h));
      const stepDur = (dur - 1) / steps.length;
      let cam = overview;
      if (t > 1) {
        const k = Math.min(steps.length - 1, Math.floor((t - 1) / stepDur));
        const prev = k === 0 ? overview : (steps[k - 1] ?? overview);
        const into = (t - 1 - k * stepDur) / 0.6;
        cam = lerpCamera(prev, steps[k] ?? overview, Math.min(1, into));
      }
      drawPanelView(ctx, panel, VIEW, cam);
    }
  }
  caption(ctx, s.narration, t / dur);
}

const FADE = 0.4;
const totalFrames = Math.ceil(totalSec * VIDEO.fps);
const encoder = new FrameEncoder({
  ...VIDEO,
  audioPath: join(OUT, "narration.wav"),
  outPath: join(OUT, "video.mp4"),
});
let drawMs = 0;
const stills = new Set([
  Math.round(VIDEO.fps * 3),
  Math.round((sceneStart[2] ?? 0) * VIDEO.fps + 120),
]);
await phase("render", async () => {
  for (let f = 0; f < totalFrames; f++) {
    const time = f / VIDEO.fps;
    const d0 = performance.now();
    let i = sceneStart.findLastIndex((s) => s <= time);
    if (i < 0) i = 0;
    const local = time - (sceneStart[i] ?? 0);
    drawScene(i, local);
    const nextStart = sceneStart[i + 1];
    if (nextStart !== undefined && nextStart - time < FADE) {
      // Crossfade: draw the next scene's first frame on top with rising alpha.
      const alpha = 1 - (nextStart - time) / FADE;
      const snapshot = createCanvas(W, H);
      snapshot.getContext("2d").drawImage(frame, 0, 0);
      drawScene(i + 1, 0);
      const next = createCanvas(W, H);
      next.getContext("2d").drawImage(frame, 0, 0);
      ctx.drawImage(snapshot, 0, 0);
      ctx.globalAlpha = alpha;
      ctx.drawImage(next, 0, 0);
      ctx.globalAlpha = 1;
    }
    drawMs += performance.now() - d0;
    if (stills.has(f)) await writeFile(join(OUT, `still-${f}.png`), await frame.encode("png"));
    await encoder.write(frame.data());
  }
  await encoder.finish();
});
timings.drawOnly = Math.round(drawMs);

await phase("gif", () => {
  const start = Math.max(0, (sceneStart[2] ?? 0) + 0.5);
  return runFfmpeg([
    "-ss",
    String(start),
    "-t",
    "6",
    "-i",
    join(OUT, "video.mp4"),
    "-vf",
    "fps=12,scale=800:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle",
    "-loop",
    "0",
    join(OUT, "preview.gif"),
  ]);
});

timings.total = Math.round(performance.now() - t0);
const result = {
  dtype: DTYPE,
  voice: values.voice,
  cpus: cpus().length,
  cpuModel: cpus()[0]?.model,
  memGb: Math.round(totalmem() / 1e9),
  videoSeconds: Number(totalSec.toFixed(1)),
  frames: totalFrames,
  narrationWords: scenes.reduce((n, s) => n + s.narration.split(/\s+/).length, 0),
  videoBytes: (await stat(join(OUT, "video.mp4"))).size,
  gifBytes: (await stat(join(OUT, "preview.gif"))).size,
  timingsMs: timings,
};
await writeFile(join(OUT, "timings.json"), `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));
