/**
 * Makes the sample PR's video with the same code the Action runs, and checks the budgets
 * in docs/PROJECT.md. CI runs this on a free runner.
 *
 *   node scripts/benchmark.ts [out-folder]
 */
import { writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { join } from "node:path";
import { formatContext } from "../src/context/format.ts";
import { makeVideo } from "../src/pipeline.ts";
import { sampleContext, sampleScript } from "../test/fixtures/sample.ts";

const outDir = process.argv[2] ?? "out/bench";
const ctx = sampleContext();
const shown = formatContext(ctx);
const res = await makeVideo({ ctx, shown, script: sampleScript(), outDir, log: console.log });

// The 326 MB voice model is downloaded once; later runs restore it from the cache.
const { "load voice": _download, ...steps } = res.timings;
const report = {
  cpus: cpus().length,
  videoSeconds: Number(res.duration.toFixed(1)),
  videoMb: Number((res.videoBytes / 1e6).toFixed(2)),
  gifMb: Number((res.gifBytes / 1e6).toFixed(2)),
  steps: res.timings,
  totalSeconds: Number(
    Object.values(steps)
      .reduce((a, b) => a + b, 0)
      .toFixed(1),
  ),
};
await writeFile(join(outDir, "timings.json"), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));

const over: string[] = [];
if (res.silent) over.push(`the voice failed: ${res.silent}`);
if (report.totalSeconds > 150) over.push(`took ${report.totalSeconds} s (budget 150)`);
if (report.videoMb > 25) over.push(`video is ${report.videoMb} MB (budget 25)`);
if (report.gifMb > 10) over.push(`GIF is ${report.gifMb} MB (budget 10)`);
if (over.length) {
  console.error(`Over budget: ${over.join("; ")}`);
  process.exitCode = 1;
}
