/**
 * Times the whole local half of a run (speech, frames, encoding, GIF) on the sample PR.
 * CI runs this on a free runner and fails when a budget in docs/PROJECT.md breaks.
 *
 *   node scripts/benchmark.ts [out-folder]
 */
import { mkdir, stat, writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { formatContext } from "../src/context/format.ts";
import { FrameEncoder, runFfmpeg } from "../src/render/ffmpeg.ts";
import { createFilm } from "../src/render/film.ts";
import { VIDEO } from "../src/render/theme.ts";
import { buildTimeline } from "../src/render/timeline.ts";
import { Kokoro } from "../src/tts/kokoro.ts";
import { writeWav } from "../src/tts/wav.ts";
import { sampleContext, sampleScript } from "../test/fixtures/sample.ts";

const OUT = process.argv[2] ?? "out/bench";
await mkdir(OUT, { recursive: true });
const ms: Record<string, number> = {};
async function phase<T>(name: string, run: () => Promise<T>): Promise<T> {
  const t0 = performance.now();
  const result = await run();
  ms[name] = Math.round(performance.now() - t0);
  return result;
}
const started = performance.now();
const ctx = sampleContext();
const script = sampleScript();

const tts = await phase("modelLoad", () => Kokoro.load("fp32"));
const speech = await phase("speech", async () => {
  const scenes = [];
  for (const s of script.scenes) {
    const parts = [];
    for (const n of s.narration) parts.push(await tts.speak(n.text.replaceAll("`", "")));
    scenes.push(parts);
  }
  return scenes;
});
const timeline = buildTimeline(
  script,
  speech.map((s) => s.map((x) => x.samples.length / x.sampleRate)),
);
const rate = speech[0]?.[0]?.sampleRate ?? 24_000;
const track = new Float32Array(Math.ceil(timeline.duration * rate));
timeline.scenes.forEach((s, i) => {
  s.captions.forEach((c, j) => {
    track.set(speech[i]?.[j]?.samples ?? [], Math.round((s.start + c.start) * rate));
  });
});
const wav = join(OUT, "narration.wav");
await writeWav(wav, track, rate);

const film = await phase("prepare", () => createFilm({ timeline, ctx, shown: formatContext(ctx) }));
const video = join(OUT, "video.mp4");
let drawing = 0;
await phase("render", async () => {
  const canvas = createCanvas(VIDEO.width, VIDEO.height);
  const c = canvas.getContext("2d");
  const enc = new FrameEncoder({ ...VIDEO, audioPath: wav, outPath: video });
  for (let f = 0; f < Math.ceil(film.duration * VIDEO.fps); f++) {
    const t0 = performance.now();
    film.draw(c, f / VIDEO.fps);
    drawing += performance.now() - t0;
    await enc.write(canvas.data());
  }
  await enc.finish();
});
ms.drawing = Math.round(drawing);
const gif = join(OUT, "preview.gif");
const look =
  "split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer:bayer_scale=5";
await phase("gif", () =>
  runFfmpeg([
    "-ss",
    "14",
    "-t",
    "6",
    "-i",
    video,
    "-vf",
    `fps=12,scale=800:-1:flags=lanczos,${look}`,
    gif,
  ]),
);
// The model is 326 MB and downloaded once; CI restores it from cache.
ms.total = Math.round(performance.now() - started) - (ms.modelLoad ?? 0);

const report = {
  cpus: cpus().length,
  seconds: Number(timeline.duration.toFixed(1)),
  videoMb: Number(((await stat(video)).size / 1e6).toFixed(2)),
  gifMb: Number(((await stat(gif)).size / 1e6).toFixed(2)),
  ms,
};
await writeFile(join(OUT, "timings.json"), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));

const over: string[] = [];
if (ms.total > 180_000) over.push(`took ${ms.total} ms (budget 180000)`);
if (report.videoMb > 25) over.push(`video is ${report.videoMb} MB (budget 25)`);
if (report.gifMb > 10) over.push(`GIF is ${report.gifMb} MB (budget 10)`);
if (over.length) {
  console.error(`Over budget: ${over.join("; ")}`);
  process.exitCode = 1;
}
