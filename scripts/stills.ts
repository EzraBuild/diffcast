/**
 * Renders one PNG per scene, for checking the design without making a video.
 *
 *   node scripts/stills.ts owner/repo#123 script.json [--theme light] [--out dir]
 *   node scripts/stills.ts --sample                   the made-up PR used by tests
 *
 * Get script.json from scripts/script.ts. Timing is estimated; no speech is made.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { createCanvas } from "@napi-rs/canvas";
import { formatContext } from "../src/context/format.ts";
import { gatherContext } from "../src/context/github.ts";
import { createFilm } from "../src/render/film.ts";
import { type ThemeName, VIDEO } from "../src/render/theme.ts";
import { buildTimeline, estimateSpeech } from "../src/render/timeline.ts";
import { Script } from "../src/script/schema.ts";
import { sampleContext, sampleScript } from "../test/fixtures/sample.ts";
import { localOctokit, parseSpec } from "./script.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    theme: { type: "string", default: "dark" },
    out: { type: "string", default: "out/stills" },
    at: { type: "string", default: "0.8" },
    sample: { type: "boolean", default: false },
  },
});

async function load() {
  if (values.sample) return { ctx: sampleContext(), script: sampleScript(), name: "scene" };
  const [spec = "", file = ""] = positionals;
  const { owner, repo, number } = parseSpec(spec);
  const ctx = await gatherContext(localOctokit(), owner, repo, number);
  const script = Script.parse(JSON.parse(await readFile(file, "utf8")));
  return { ctx, script, name: `${repo}-${number}` };
}

const { ctx, script, name: prefix } = await load();
const timeline = buildTimeline(script, estimateSpeech(script));
const theme = values.theme as ThemeName;
const film = await createFilm({ timeline, ctx, shown: formatContext(ctx), theme });
const canvas = createCanvas(VIDEO.width, VIDEO.height);
await mkdir(values.out, { recursive: true });
for (const [i, s] of timeline.scenes.entries()) {
  film.draw(canvas.getContext("2d"), s.start + s.duration * Number(values.at));
  const name = `${prefix}-${i + 1}-${s.scene.type}${theme === "light" ? "-light" : ""}.png`;
  await writeFile(join(values.out, name), await canvas.encode("png"));
  console.log(join(values.out, name));
}
console.log(`estimated length ${timeline.duration.toFixed(1)}s`);
