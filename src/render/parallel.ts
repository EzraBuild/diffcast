import { availableParallelism } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import type { FilmInput } from "./film.ts";
import type { SegmentJob } from "./render-worker.ts";

/**
 * Threads that draw frames, each with its own encoder: 2 when there are 3 cores or more.
 * Measured with scripts/render-sweep.ts: on GitHub's 4-core runner 2 threads were fastest
 * (16.4 s against 17.5 s for one, and no better with 3 or 4), and on a 12-core laptop more
 * than 2 made each frame far slower, because the threads share the canvas's native code.
 * DIFFCAST_RENDER_THREADS overrides it.
 */
export function renderThreads(): number {
  const set = Number(process.env.DIFFCAST_RENDER_THREADS);
  if (Number.isInteger(set) && set > 0) return set;
  return availableParallelism() >= 3 ? 2 : 1;
}

/** Splits frames 0..frames into at most n stretches of nearly equal length, none empty. */
export function splitFrames(frames: number, n: number): Array<[number, number]> {
  const count = Math.max(1, Math.min(n, frames));
  const ranges: Array<[number, number]> = [];
  for (let i = 0; i < count; i++)
    ranges.push([Math.round((i * frames) / count), Math.round(((i + 1) * frames) / count)]);
  return ranges.filter(([a, b]) => b > a);
}

/**
 * Draws and encodes the video's frames in several threads at once, one stretch each, and
 * returns the pieces in order. They join without re-encoding (see muxSegments). The film
 * draws any moment on its own, so the split changes nothing in the picture.
 */
export async function renderSegments(
  film: FilmInput,
  frames: number,
  dir: string,
  threads = renderThreads(),
): Promise<string[]> {
  const ranges = splitFrames(frames, threads);
  const paths = ranges.map((_, i) => join(dir, `segment-${i}.mp4`));
  const workers: Worker[] = [];
  const run = (job: SegmentJob) =>
    new Promise<void>((resolve, reject) => {
      const worker = new Worker(new URL("./render-worker.ts", import.meta.url), {
        workerData: job,
      });
      workers.push(worker);
      let answered = false;
      worker.once("message", (m: { ok: boolean; error?: string }) => {
        answered = true;
        if (m.ok) resolve();
        else reject(new Error(m.error ?? "A render thread failed"));
      });
      worker.once("error", (err) => {
        answered = true;
        reject(err);
      });
      worker.once("exit", (code) => {
        if (!answered) reject(new Error(`A render thread stopped (exit ${code})`));
      });
    });
  const jobs = ranges.map(([from, to], i) => run({ film, from, to, outPath: paths[i] ?? "" }));
  // Every job is watched, so a second failure is never an unhandled rejection (the speech
  // library's eSpeak code turns those into a hard exit).
  for (const job of jobs) job.catch(() => {});
  try {
    await Promise.all(jobs);
  } catch (err) {
    // One failed: the others would only waste the runner's time.
    await Promise.all(workers.map((w) => w.terminate()));
    throw err;
  }
  return paths;
}
