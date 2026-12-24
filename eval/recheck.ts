/**
 * Checks the saved eval scripts again with the current rules, without calling a model.
 *
 *   node eval/recheck.ts
 *
 * Every saved script passed the rules of its day and was audited by the judge, so whatever
 * a new rule flags here is either a real catch or a false alarm. Read each one.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { localOctokit, parseSpec } from "../scripts/script.ts";
import { formatContext } from "../src/context/format.ts";
import { gatherContext } from "../src/context/github.ts";
import type { Script } from "../src/script/schema.ts";
import { validateScript } from "../src/script/validate.ts";

const RAW = "docs/eval/raw";
const gh = localOctokit();
let flagged = 0;
for (const file of (await readdir(RAW)).filter((f) => f.endsWith(".json")).sort()) {
  const saved = JSON.parse(await readFile(join(RAW, file), "utf8")) as {
    pr: string;
    script: Script;
  };
  const { owner, repo, number } = parseSpec(saved.pr);
  const ctx = await gatherContext(gh, owner, repo, number).catch((err: { status?: number }) => {
    console.log(`${saved.pr}: could not read it (HTTP ${err.status})`);
  });
  if (!ctx) continue;
  const problems = validateScript(saved.script, ctx, formatContext(ctx));
  flagged += problems.length;
  console.log(`${saved.pr}: ${problems.length}`);
  for (const p of problems) console.log(`  - ${p.message}`);
}
console.log(`\n${flagged} flagged`);
