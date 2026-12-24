/**
 * Renders the sample video with 1, 2, 3 and 4 drawing threads and prints how long each
 * took, to choose the default for the machine it runs on. A tone stands in for the voice,
 * so only rendering is measured.
 *
 *   node scripts/render-sweep.ts [out-folder] [max-threads]
 */
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { formatContext } from "../src/context/format.ts";
import { makeVideo } from "../src/pipeline.ts";
import type { Speaker } from "../src/tts/narrate.ts";
import { sampleContext, sampleScript } from "../test/fixtures/sample.ts";

const outDir = process.argv[2] ?? "out/sweep";
const max = Number(process.argv[3] ?? 4);
const ctx = sampleContext();
const shown = formatContext(ctx);
/** About as long as the real voice: 2.6 words a second. */
const tone: Speaker = {
  speak: async (text) => {
    const seconds = Math.max(1, text.split(/\s+/).length / 2.6);
    const samples = Float32Array.from({ length: Math.round(24_000 * seconds) }, (_, i) =>
      Math.sin(i / 9),
    );
    return { samples: samples.map((s) => s * 0.3), sampleRate: 24_000 };
  },
};

const results: Record<string, number> = {};
for (let threads = 1; threads <= max; threads++) {
  process.env.DIFFCAST_RENDER_THREADS = String(threads);
  const dir = join(outDir, `threads-${threads}`);
  const res = await makeVideo({
    ctx,
    shown,
    script: sampleScript(),
    outDir: dir,
    voices: [async () => tone],
  });
  results[`${threads} thread${threads > 1 ? "s" : ""}`] = res.timings.render ?? Number.NaN;
  await rm(dir, { recursive: true, force: true });
}
console.log(JSON.stringify({ render: results }, null, 2));
