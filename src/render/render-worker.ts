/**
 * Renders one stretch of the video in its own thread: its own canvas, its own FFmpeg.
 * Started by renderParallel(), never directly.
 */
import { parentPort, workerData } from "node:worker_threads";
import { createCanvas } from "@napi-rs/canvas";
import { FrameEncoder } from "./ffmpeg.ts";
import { createFilm, type FilmInput } from "./film.ts";
import { VIDEO } from "./theme.ts";

export interface SegmentJob {
  film: FilmInput;
  /** First frame, and the frame after the last one. */
  from: number;
  to: number;
  outPath: string;
}

const job = workerData as SegmentJob;
/** Buffers arrive in a worker as plain byte arrays; the image decoder wants Buffers. */
function withBuffers(input: FilmInput): FilmInput {
  const shots = input.preview;
  if (!shots) return input;
  const preview = { ...shots, after: Buffer.from(shots.after) };
  if (shots.before) preview.before = Buffer.from(shots.before);
  return { ...input, preview };
}
try {
  const film = await createFilm(withBuffers(job.film));
  const canvas = createCanvas(VIDEO.width, VIDEO.height);
  const ctx = canvas.getContext("2d");
  const encoder = new FrameEncoder({ ...VIDEO, outPath: job.outPath });
  for (let f = job.from; f < job.to; f++) {
    film.draw(ctx, f / VIDEO.fps);
    await encoder.write(canvas.data());
  }
  await encoder.finish();
  parentPort?.postMessage({ ok: true });
} catch (err) {
  parentPort?.postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) });
}
