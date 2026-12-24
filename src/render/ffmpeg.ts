import { spawn } from "node:child_process";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

/** Path to FFmpeg: $DIFFCAST_FFMPEG, else the ffmpeg-static binary. */
export function ffmpegPath(): string {
  const fromEnv = process.env.DIFFCAST_FFMPEG;
  if (fromEnv) return fromEnv;
  const require = createRequire(import.meta.url);
  const path = require("ffmpeg-static") as string | null;
  if (!path) throw new Error("No FFmpeg binary for this platform. Set DIFFCAST_FFMPEG.");
  return path;
}

const COMMON = ["-hide_banner", "-loglevel", "error", "-y"];

/** Narration at a steady loudness (EBU R128, -16 LUFS), as AAC. */
const AUDIO = [
  "-af",
  "loudnorm=I=-16:TP=-1.5:LRA=11",
  "-c:a",
  "aac",
  "-b:a",
  "96k",
  "-ar",
  "48000",
];

/** Starts FFmpeg and resolves when it ends, or rejects with the end of what it printed. */
function start(args: string[], stdin: "pipe" | "ignore") {
  const proc = spawn(ffmpegPath(), [...COMMON, ...args], { stdio: [stdin, "ignore", "pipe"] });
  let stderr = "";
  proc.stderr?.on("data", (d: Buffer) => {
    stderr = (stderr + d.toString()).slice(-4000);
  });
  const done = new Promise<void>((resolve, reject) => {
    proc.on("error", (err) => reject(new Error(`Could not start FFmpeg: ${err.message}`)));
    proc.on("close", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg stopped (${signal ?? `exit ${code}`}): ${stderr.trim()}`));
    });
  });
  // The caller awaits `done` at the end; until then a rejection must not look unhandled.
  done.catch(() => {});
  return { proc, done };
}

export const runFfmpeg = (args: string[]): Promise<void> => start(args, "ignore").done;

export interface EncoderOptions {
  width: number;
  height: number;
  fps: number;
  outPath: string;
  audioPath?: string | undefined;
  /** FFmpeg metadata file with chapter marks. */
  chapterFile?: string | undefined;
}

/** Streams raw RGBA frames into FFmpeg and writes an H.264 MP4. */
export class FrameEncoder {
  private readonly proc;
  private readonly done: Promise<void>;
  private ended = false;

  constructor(o: EncoderOptions) {
    const args = ["-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${o.width}x${o.height}`];
    args.push("-r", String(o.fps), "-i", "pipe:0");
    let inputs = 1;
    const map = ["-map", "0:v"];
    if (o.audioPath) {
      args.push("-i", o.audioPath);
      map.push("-map", `${inputs++}:a`);
    }
    if (o.chapterFile) {
      args.push("-f", "ffmetadata", "-i", o.chapterFile);
      map.push("-map_metadata", String(inputs), "-map_chapters", String(inputs));
      inputs++;
    }
    args.push(...map, "-c:v", "libx264", "-preset", "veryfast", "-crf", "22");
    // Typical videos stay far below this; it makes the 25 MB budget impossible to break.
    args.push("-maxrate", "2500k", "-bufsize", "5000k");
    // Tagged and converted as BT.709, so the near-black and the accent look the same everywhere.
    args.push("-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p");
    args.push("-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709");
    if (o.audioPath) args.push(...AUDIO);
    args.push("-movflags", "+faststart", o.outPath);
    const { proc, done } = start(args, "pipe");
    this.proc = proc;
    this.done = done.finally(() => {
      this.ended = true;
    });
    this.done.catch(() => {});
    // If FFmpeg stops early, writes fail with EPIPE; finish() reports the real reason.
    proc.stdin?.on("error", () => {});
  }

  /**
   * Writes one frame. The encoder holds on to the buffer until it is sent, so pass a fresh
   * one each time, as canvas.data() gives. (Copying it cost 8 MB a frame.)
   */
  async write(rgba: Buffer): Promise<void> {
    const { stdin } = this.proc;
    if (this.ended || !stdin || stdin.destroyed) {
      await this.done;
      throw new Error("FFmpeg stopped before all frames were written");
    }
    if (stdin.write(rgba)) return;
    // once() rejects with EPIPE if FFmpeg just died. Wait for FFmpeg's own error instead.
    await Promise.race([once(stdin, "drain").catch(() => this.done), this.done]);
  }

  async finish(): Promise<void> {
    this.proc.stdin?.end();
    await this.done;
  }
}

export interface MuxOptions {
  /** Video pieces in order, all encoded with the same settings. */
  segments: string[];
  outPath: string;
  audioPath?: string | undefined;
  chapterFile?: string | undefined;
}

/**
 * Joins video pieces without re-encoding them, and adds the narration and the chapters.
 * Each piece starts with a key frame, which is what lets them join as they are.
 */
export async function muxSegments(o: MuxOptions): Promise<void> {
  const list = `${o.outPath}.segments.txt`;
  // Absolute: FFmpeg reads relative paths in the list from the list's own folder.
  const quote = (path: string) => `'${resolve(path).replaceAll("'", "'\\''")}'`;
  await writeFile(list, `${o.segments.map((s) => `file ${quote(s)}`).join("\n")}\n`);
  const args = ["-f", "concat", "-safe", "0", "-i", list];
  let inputs = 1;
  const map = ["-map", "0:v"];
  if (o.audioPath) {
    args.push("-i", o.audioPath);
    map.push("-map", `${inputs++}:a`);
  }
  if (o.chapterFile) {
    args.push("-f", "ffmetadata", "-i", o.chapterFile);
    map.push("-map_metadata", String(inputs), "-map_chapters", String(inputs));
    inputs++;
  }
  args.push(...map, "-c:v", "copy");
  if (o.audioPath) args.push(...AUDIO);
  await runFfmpeg([...args, "-movflags", "+faststart", o.outPath]);
}

/** Makes a looping GIF from parts of a video, given as [start, end] in seconds. */
export function encodeGif(
  video: string,
  out: string,
  cuts: Array<[number, number]>,
  opts: { width?: number; fps?: number } = {},
): Promise<void> {
  const { width = 800, fps = 12 } = opts;
  if (cuts.length === 0) throw new Error("The GIF needs at least one cut");
  const trims = cuts.map(
    ([a, b], i) => `[0:v]trim=${a.toFixed(3)}:${b.toFixed(3)},setpts=PTS-STARTPTS[c${i}]`,
  );
  const joined = `${cuts.map((_, i) => `[c${i}]`).join("")}concat=n=${cuts.length}:v=1[v]`;
  const small = `[v]fps=${fps},scale=${width}:-1:flags=lanczos,split[a][b]`;
  const palette = "[a]palettegen=max_colors=128:stats_mode=diff[p]";
  const use = "[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle";
  return runFfmpeg([
    "-i",
    video,
    "-filter_complex",
    [...trims, joined, small, palette, use].join(";"),
    "-loop",
    "0",
    out,
  ]);
}
