import { spawn } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";

/** Path to FFmpeg: $DIFFCAST_FFMPEG, else the ffmpeg-static binary. */
export function ffmpegPath(): string {
  const fromEnv = process.env.DIFFCAST_FFMPEG;
  if (fromEnv) return fromEnv;
  const require = createRequire(import.meta.url);
  const path = require("ffmpeg-static") as string | null;
  if (!path) throw new Error("No FFmpeg binary for this platform. Set DIFFCAST_FFMPEG.");
  return path;
}

/** Runs FFmpeg to completion. Rejects with the tail of stderr on failure. */
export async function runFfmpeg(args: string[]): Promise<void> {
  const proc = spawn(ffmpegPath(), ["-hide_banner", "-loglevel", "error", "-y", ...args], {
    stdio: ["ignore", "ignore", "pipe"],
  });
  let stderr = "";
  proc.stderr.on("data", (d: Buffer) => {
    stderr = (stderr + d.toString()).slice(-4000);
  });
  const [code] = (await once(proc, "close")) as [number | null];
  if (code !== 0) throw new Error(`FFmpeg exited with ${code}: ${stderr.trim()}`);
}

export interface EncoderOptions {
  width: number;
  height: number;
  fps: number;
  audioPath?: string;
  outPath: string;
  crf?: number;
}

/** Streams raw RGBA frames into FFmpeg and writes an H.264 MP4. */
export class FrameEncoder {
  private readonly proc;
  private stderr = "";
  private readonly closed: Promise<[number | null]>;

  constructor(opts: EncoderOptions) {
    const args = [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgba",
      "-s",
      `${opts.width}x${opts.height}`,
      "-r",
      String(opts.fps),
      "-i",
      "pipe:0",
    ];
    if (opts.audioPath) args.push("-i", opts.audioPath);
    args.push(
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-tune",
      "stillimage",
      "-crf",
      String(opts.crf ?? 23),
      "-pix_fmt",
      "yuv420p",
    );
    if (opts.audioPath) args.push("-c:a", "aac", "-b:a", "96k", "-ac", "1", "-shortest");
    args.push("-movflags", "+faststart", opts.outPath);
    this.proc = spawn(ffmpegPath(), args, { stdio: ["pipe", "ignore", "pipe"] });
    this.proc.stderr.on("data", (d: Buffer) => {
      this.stderr = (this.stderr + d.toString()).slice(-4000);
    });
    this.closed = once(this.proc, "close") as Promise<[number | null]>;
    // If FFmpeg exits early, writes fail with EPIPE. Keep that from crashing the process;
    // finish() reports FFmpeg's own error instead.
    this.proc.stdin.on("error", () => {});
  }

  /** Writes one frame. The buffer is copied, so the caller may draw over it right away. */
  async write(rgba: Buffer): Promise<void> {
    if (this.proc.exitCode !== null || this.proc.stdin.destroyed) {
      await this.finish();
      throw new Error("FFmpeg stopped before all frames were written");
    }
    if (!this.proc.stdin.write(Buffer.from(rgba))) {
      await Promise.race([once(this.proc.stdin, "drain"), this.closed]);
    }
  }

  async finish(): Promise<void> {
    this.proc.stdin.end();
    const [code] = await this.closed;
    if (code !== 0) throw new Error(`FFmpeg exited with ${code}: ${this.stderr.trim()}`);
  }
}
