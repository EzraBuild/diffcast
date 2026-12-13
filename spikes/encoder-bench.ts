/** Micro-benchmark: raw frame pipe throughput and x264 speed. node spikes/encoder-bench.ts */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync } from "node:fs";
import { ffmpegPath } from "../src/render/ffmpeg.ts";

const W = 1920;
const H = 1080;
const N = 300;
const frame = Buffer.alloc(W * H * 4, 7);
mkdirSync("out", { recursive: true });

async function run(name: string, outArgs: string[], pixFmt = "rgba", bytes = W * H * 4) {
  const p = spawn(
    ffmpegPath(),
    [
      "-loglevel",
      "error",
      "-y",
      "-f",
      "rawvideo",
      "-pix_fmt",
      pixFmt,
      "-s",
      `${W}x${H}`,
      "-r",
      "30",
      "-i",
      "pipe:0",
      ...outArgs,
    ],
    { stdio: ["pipe", "ignore", "inherit"] },
  );
  const buf = frame.subarray(0, bytes);
  const t = performance.now();
  for (let i = 0; i < N; i++) {
    buf[i % bytes] = i & 255;
    if (!p.stdin.write(Buffer.from(buf))) await once(p.stdin, "drain");
  }
  p.stdin.end();
  await once(p, "close");
  const ms = performance.now() - t;
  console.log(`${name}: ${(N / (ms / 1000)).toFixed(0)} fps`);
}

await run("pipe only (null)", ["-f", "null", "-"]);
await run("x264 veryfast", [
  "-c:v",
  "libx264",
  "-preset",
  "veryfast",
  "-pix_fmt",
  "yuv420p",
  "-f",
  "mp4",
  "out/bench.mp4",
]);
await run("x264 ultrafast", [
  "-c:v",
  "libx264",
  "-preset",
  "ultrafast",
  "-pix_fmt",
  "yuv420p",
  "-f",
  "mp4",
  "out/bench.mp4",
]);
