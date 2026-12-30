/**
 * Writes and checks the script for a PR, without rendering anything.
 *
 *   node scripts/script.ts owner/repo#123 [...]     writes out/scripts/<repo>-<n>.{json,md}
 *
 * Uses ANTHROPIC_API_KEY or GOOGLE_GENERATIVE_AI_API_KEY from .env.local when set,
 * otherwise the local `claude` CLI. DIFFCAST_PROVIDER and DIFFCAST_MODEL override.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { loadEnvFile } from "node:process";
import { Octokit } from "@octokit/rest";
import { type Inputs, readInputs } from "../src/action/inputs.ts";
import { gatherContext } from "../src/context/github.ts";
import { type GenerateResult, generateScript } from "../src/script/generate.ts";
import { createModel } from "../src/script/models/index.ts";
import { narrationWords } from "../src/script/validate.ts";

const OUT = "out/scripts";

/** The Action's inputs, from .env.local and the environment. */
export function localInputs(): Inputs {
  if (existsSync(".env.local")) loadEnvFile(".env.local");
  const env: NodeJS.ProcessEnv = { ...process.env, GITHUB_TOKEN: "unused" };
  const noKey = !env.ANTHROPIC_API_KEY && !env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (noKey && !env.DIFFCAST_PROVIDER) env.DIFFCAST_PROVIDER = "claude-cli";
  return readInputs(env);
}

export function localModel() {
  const inputs = localInputs();
  return { model: createModel(inputs), provider: inputs.provider };
}

export function localOctokit(): Octokit {
  const token = process.env.GITHUB_TOKEN ?? execFileSync("gh", ["auth", "token"]).toString().trim();
  return new Octokit({ auth: token });
}

export function parseSpec(spec: string): { owner: string; repo: string; number: number } {
  const m = /^([^/]+)\/([^#]+)#(\d+)$/.exec(spec);
  if (!m) throw new Error(`Expected owner/repo#123, got ${spec}`);
  return { owner: m[1] ?? "", repo: m[2] ?? "", number: Number(m[3]) };
}

/** The script as readable Markdown, with the refs behind every sentence. */
export function scriptMarkdown(
  spec: string,
  title: string,
  res: Pick<GenerateResult, "script">,
): string {
  const md = [`# ${spec}: ${title}`, "", `**Summary:** ${res.script.summary}`, ""];
  res.script.scenes.forEach((s, i) => {
    md.push(`## ${i + 1}. ${s.type}: ${s.title}${s.subtitle ? ` / ${s.subtitle}` : ""}`, "");
    if (s.type === "code")
      md.push(
        `On screen: ${s.hunk}, rows ${s.focus.map((f) => `${f.from}-${f.to}`).join(", ")}`,
        "",
      );
    for (const n of s.narration) md.push(`- ${n.text} _[${n.refs.join(", ")}]_`);
    for (const it of s.items) md.push(`  - (shown) ${it.text} _[${it.refs.join(", ")}]_`);
    for (const e of s.edges) md.push(`  - (arrow) ${e.from} -> ${e.to}: ${e.label}`);
    md.push("");
  });
  return md.join("\n");
}

async function main() {
  const specs = process.argv.slice(2);
  if (!specs.length) throw new Error("Usage: node scripts/script.ts owner/repo#123 [...]");
  const { model, provider } = localModel();
  const octokit = localOctokit();
  await mkdir(OUT, { recursive: true });
  console.log(`model: ${model.name} (${provider})`);
  await Promise.all(
    specs.map(async (spec) => {
      const { owner, repo, number } = parseSpec(spec);
      const ctx = await gatherContext(octokit, owner, repo, number);
      const t0 = performance.now();
      const res = await generateScript(model, ctx);
      const secs = Math.round((performance.now() - t0) / 1000);
      const file = join(OUT, `${repo}-${number}`);
      await writeFile(`${file}.json`, `${JSON.stringify(res.script, null, 2)}\n`);
      await writeFile(`${file}.md`, scriptMarkdown(spec, ctx.title, res));
      const u = res.usage;
      console.log(
        `${spec}: ${narrationWords(res.script)} words, ${res.turns} turn(s), ${secs}s, tokens in ${u.inputTokens} (cached ${u.cachedTokens}) out ${u.outputTokens}`,
      );
      for (const [i, h] of res.history.entries())
        for (const p of h) console.log(`    turn ${i + 1}: ${p}`);
      for (const c of res.cut) console.log(`    CUT: ${c}`);
    }),
  );
}

if (import.meta.main) await main();
