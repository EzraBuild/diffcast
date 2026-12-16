/**
 * Shows what Diffcast would tell the model about a PR. No model is called.
 *
 *   node scripts/context.ts owner/repo#123 [--full]
 */
import { execFileSync } from "node:child_process";
import { Octokit } from "@octokit/rest";
import { formatContext } from "../src/context/format.ts";
import { gatherContext } from "../src/context/github.ts";

const token = process.env.GITHUB_TOKEN ?? execFileSync("gh", ["auth", "token"]).toString().trim();
const octokit = new Octokit({ auth: token });
const full = process.argv.includes("--full");

for (const spec of process.argv.slice(2).filter((a) => !a.startsWith("--"))) {
  const m = /^([^/]+)\/([^#]+)#(\d+)$/.exec(spec);
  if (!m) throw new Error(`Expected owner/repo#123, got ${spec}`);
  const [, owner = "", repo = "", n = ""] = m;
  const t0 = performance.now();
  const ctx = await gatherContext(octokit, owner, repo, Number(n));
  const secs = ((performance.now() - t0) / 1000).toFixed(1);
  const p = formatContext(ctx);
  if (full) {
    console.log(p.text);
    continue;
  }
  const skipped = Map.groupBy(
    ctx.files.filter((f) => f.skipped),
    (f) => f.skipped,
  );
  const top = [...p.shown.values()].sort((a, b) => b.hunk.score - a.hunk.score).slice(0, 3);
  console.log(`${spec}  ${ctx.title}`);
  console.log(
    `  ${ctx.shape}, ${ctx.files.length} files, +${ctx.additions} -${ctx.deletions}, read in ${secs}s`,
  );
  console.log(
    `  hunks shown ${p.shown.size}, omitted ${p.omitted.length}, prompt ${Math.round(p.text.length / 1000)}K chars`,
  );
  console.log(
    `  skipped: ${[...skipped].map(([k, v]) => `${k} ${v.length}`).join(", ") || "none"}`,
  );
  console.log(
    `  issue: ${ctx.linkedIssue?.number ?? "none"}, notes: ${ctx.notes.join(" ") || "none"}`,
  );
  for (const { hunk } of top)
    console.log(`  ${hunk.score}  ${hunk.file} ${hunk.header.slice(0, 60)}`);
}
