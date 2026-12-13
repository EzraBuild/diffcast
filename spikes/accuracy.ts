/**
 * Spike #3: can the model write a grounded 60-second script from a real PR?
 *
 *   node spikes/accuracy.ts [owner/repo#number ...]
 *
 * Uses GITHUB_TOKEN (or `gh auth token`) to read public PRs, and the local `claude` CLI
 * as the model. Writes out/accuracy/<repo>-<n>.json and .md for grading.
 */
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Octokit } from "@octokit/rest";
import { gatherContext } from "../src/context/github.ts";
import { generateScript } from "../src/script/generate.ts";
import { ClaudeCliModel } from "../src/script/models/claude-cli.ts";

const DEFAULT_PRS = [
  "BurntSushi/ripgrep#3627",
  "pallets/flask#6096",
  "pallets/flask#5928",
  "charmbracelet/bubbletea#1915",
  "vitejs/vite#24337",
];

const OUT = "out/accuracy";
const token = process.env.GITHUB_TOKEN ?? execFileSync("gh", ["auth", "token"]).toString().trim();
const octokit = new Octokit({ auth: token });
const model = new ClaudeCliModel(process.env.DIFFCAST_MODEL ?? "claude-opus-5-5");
await mkdir(OUT, { recursive: true });

const prs = process.argv.slice(2).length ? process.argv.slice(2) : DEFAULT_PRS;
const rows: string[] = [];
await Promise.all(
  prs.map(async (spec) => {
    const m = /^([^/]+)\/([^#]+)#(\d+)$/.exec(spec);
    if (!m) throw new Error(`Bad PR spec ${spec}`);
    const [, owner = "", repo = "", num = ""] = m;
    const t0 = performance.now();
    const ctx = await gatherContext(octokit, owner, repo, Number(num));
    const res = await generateScript(model, ctx);
    const secs = ((performance.now() - t0) / 1000).toFixed(0);
    const slug = `${repo}-${num}`;
    await writeFile(join(OUT, `${slug}.json`), JSON.stringify(res.script, null, 2));
    await writeFile(join(OUT, `${slug}.prompt.txt`), res.prompt.text);
    const md: string[] = [
      `# ${spec}: ${ctx.title}`,
      "",
      `shape: ${ctx.shape}, files: ${ctx.files.length}, +${ctx.additions} -${ctx.deletions}, hunks shown: ${res.prompt.shown.size}, omitted: ${res.prompt.omitted.length}`,
      `attempts: ${res.attempts}, cost: $${res.costUsd.toFixed(3)}, time: ${secs}s`,
      `first-pass problems: ${res.firstErrors.length ? res.firstErrors.join(" | ") : "none"}`,
      `final problems: ${res.errors.length ? res.errors.join(" | ") : "none"}`,
      "",
      `**Summary:** ${res.script.summary}`,
      "",
    ];
    let words = 0;
    res.script.scenes.forEach((s, i) => {
      md.push(`## ${i + 1}. ${s.type}: ${s.title} / ${s.subtitle}`);
      if (s.type === "code")
        md.push(`hunk ${s.hunk}, focus ${s.focus.map((f) => `${f.from}-${f.to}`).join(", ")}`);
      for (const n of s.narration) {
        words += n.text.split(/\s+/).length;
        md.push(`- ${n.text}  _[${n.refs.join(", ")}]_`);
      }
      for (const it of s.items) md.push(`  - item: ${it.text}  _[${it.refs.join(", ")}]_`);
      if (s.nodes.length)
        md.push(`  - diagram: ${s.edges.map((e) => `${e.from} -${e.label}-> ${e.to}`).join("; ")}`);
      md.push("");
    });
    md.splice(3, 0, `narration words: ${words}`);
    await writeFile(join(OUT, `${slug}.md`), md.join("\n"));
    rows.push(
      `${spec}\t${res.attempts}\t${res.errors.length}\t${words}w\t$${res.costUsd.toFixed(3)}\t${secs}s`,
    );
    console.log(`done ${spec}`);
  }),
);
console.log(rows.join("\n"));
