/**
 * Makes the video for any PR on this machine, without posting anything.
 *
 *   node scripts/make.ts owner/repo#123 [script.json] [--out dir] [--theme light]
 *
 * With script.json (from scripts/script.ts) no model is called. The script is checked
 * against the PR again either way.
 */
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { formatContext } from "../src/context/format.ts";
import { gatherContext } from "../src/context/github.ts";
import { makeVideo } from "../src/pipeline.ts";
import type { ThemeName } from "../src/render/theme.ts";
import { generateScript } from "../src/script/generate.ts";
import { Script } from "../src/script/schema.ts";
import { validateScript } from "../src/script/validate.ts";
import { voicesFor } from "../src/tts/voices.ts";
import { localInputs, localModel, localOctokit, parseSpec } from "./script.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string", default: "out/video" },
    theme: { type: "string", default: "dark" },
  },
});
const [spec = "", file] = positionals;
const { owner, repo, number } = parseSpec(spec);
const ctx = await gatherContext(localOctokit(), owner, repo, number);
const shown = formatContext(ctx);
const script = file
  ? Script.parse(JSON.parse(await readFile(file, "utf8")))
  : (await generateScript(localModel().model, ctx)).script;
const problems = validateScript(script, ctx, shown);
if (problems.length) {
  for (const p of problems) console.error(p.message);
  throw new Error("The script does not match this PR");
}
const res = await makeVideo({
  ctx,
  shown,
  script,
  outDir: values.out,
  voices: voicesFor(localInputs(), console.log),
  theme: values.theme as ThemeName,
  log: console.log,
});
const mb = (n: number) => `${(n / 1e6).toFixed(2)} MB`;
console.log(`${res.videoPath}: ${res.duration.toFixed(1)} s, ${mb(res.videoBytes)}`);
console.log(`${res.gifPath}: ${mb(res.gifBytes)}`);
if (res.voiceChanged) console.warn(`Read by the free voice: ${res.voiceChanged}`);
if (res.silent) {
  console.error(`No voice: ${res.silent}`);
  process.exitCode = 1;
}
