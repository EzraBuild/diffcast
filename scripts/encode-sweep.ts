/**
 * Times FFmpeg alone on real frames of the sample video with a few encoder settings, to
 * see whether encoding or drawing limits rendering on this machine.
 *
 *   node scripts/encode-sweep.ts [out-folder]
 */
import { spawn } from "node:child_process";
import { mkdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { formatContext } from "../src/context/format.ts";
import { ffmpegPath } from "../src/render/ffmpeg.ts";
import { createFilm } from "../src/render/film.ts";
import { VIDEO } from "../src/render/theme.ts";
import { buildTimeline, estimateSpeech } from "../src/render/timeline.ts";
import { sampleContext, sampleScript } from "../test/fixtures/sample.ts";

const outDir = process.argv[2] ?? "out/encode";
await mkdir(outDir, { recursive: true });
const ctx = sampleContext();
const script = sampleScript();
const timeline = buildTimeline(script, estimateSpeech(script));
const film = await createFilm({ timeline, ctx, shown: formatContext(ctx) });
const canvas = createCanvas(VIDEO.width, VIDEO.height);
const c = canvas.getContext("2d");

// 600 real frames: 20 seconds spread over the whole video, drawn once.
const FRAMES = 600;
let t = performance.now();
const frames: Buffer[] = [];
for (let i = 0; i < FRAMES; i++) {
  film.draw(c, (i / FRAMES) * film.duration);
  frames.push(canvas.data());
}
const drawMs = (performance.now() - t) / FRAMES;

const base = ["-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba"];
base.push("-s", `${VIDEO.width}x${VIDEO.height}`, "-r", String(VIDEO.fps), "-i", "pipe:0");
const colour = "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p";
const VARIANTS: Record<string, string[]> = {
  "veryfast (now)": ["-vf", colour, "-c:v", "libx264", "-preset", "veryfast", "-crf", "22"],
  superfast: ["-vf", colour, "-c:v", "libx264", "-preset", "superfast", "-crf", "22"],
  ultrafast: ["-vf", colour, "-c:v", "libx264", "-preset", "ultrafast", "-crf", "22"],
  "veryfast, 4 filter threads": [
    "-filter_threads",
    "4",
    "-vf",
    colour,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "22",
  ],
  "colour conversion only": ["-vf", colour, "-f", "null"],
};

const results: Record<string, string> = { "drawing alone": `${drawMs.toFixed(1)} ms/frame` };
for (const [name, args] of Object.entries(VARIANTS)) {
  const out = name.includes("only") ? "-" : join(outDir, `${name.replace(/\W+/g, "-")}.mp4`);
  t = performance.now();
  await new Promise<void>((resolve, reject) => {
    const p = spawn(ffmpegPath(), [...base, ...args, out], {
      stdio: ["pipe", "ignore", "inherit"],
    });
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${name}: exit ${code}`))));
    (async () => {
      for (const f of frames)
        if (!p.stdin.write(f)) await new Promise((r) => p.stdin.once("drain", r));
      p.stdin.end();
    })();
  });
  const ms = (performance.now() - t) / FRAMES;
  const size = out === "-" ? "" : `, ${((await stat(out)).size / 1e6).toFixed(2)} MB`;
  results[name] = `${ms.toFixed(1)} ms/frame (${Math.round(1000 / ms)} fps)${size}`;
}
await rm(outDir, { recursive: true, force: true });
console.log(JSON.stringify({ cpus: (await import("node:os")).cpus().length, results }, null, 2));
