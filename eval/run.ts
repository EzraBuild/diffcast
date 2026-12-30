/**
 * Writes and grades a script for every PR in eval/prs.json.
 *
 *   node eval/run.ts            finishes what is missing, then writes docs/eval/results.md
 *   node eval/run.ts --fresh    starts over
 *   node eval/run.ts --report   only rebuilds the report
 *   --out docs/eval/gemini      writes there instead, so another writer keeps its own results
 *   --write-only                writes the scripts without grading them, such as in CI with a key
 *   --grade-only                grades scripts written elsewhere, and writes none
 *   --only redis-16520,...      only these PRs
 *   --workers 1                 how many PRs at once (3), fewer for a low rate limit
 *
 * Needs `gh` and the `claude` CLI, or an API key in .env.local for the writer. The model is
 * DIFFCAST_MODEL; set DIFFCAST_FALLBACK_MODEL=none so a busy model isn't graded as another.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { localModel, localOctokit, parseSpec, scriptMarkdown } from "../scripts/script.ts";
import { gatherContext } from "../src/context/github.ts";
import { type Draft, generateScript } from "../src/script/generate.ts";
import type { Script } from "../src/script/schema.ts";
import { narrationWords } from "../src/script/validate.ts";
import { JUDGE_MODEL, type Judgement, judge, statements } from "./judge.ts";

interface Entry {
  pr: string;
  title: string;
  lines: number;
}
/** A script, before the judge has seen it. */
interface Written extends Entry {
  /** The model that wrote it. Missing in results from before 2026-12-30: the default model. */
  writer?: string;
  files: number;
  shape: string;
  turns: number;
  cut: number;
  seconds: number;
  /** Each turn: its time, its tokens and when its script began. */
  drafts?: Draft[];
  words: number;
  script: Script;
  judgement?: Judgement;
}
interface Result extends Written {
  judgement: Judgement;
}

const out = process.argv.indexOf("--out");
const DIR = out > 0 ? (process.argv[out + 1] ?? "") : "docs/eval";
if (!DIR) throw new Error("--out needs a folder");
const RAW = join(DIR, "raw");
const slug = (pr: string) => pr.replace(/^[^/]+\//, "").replace("#", "-");
const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const only = arg("--only")?.split(",");
const entries = (JSON.parse(await readFile("eval/prs.json", "utf8")) as Entry[]).filter(
  (e) => !only || only.includes(slug(e.pr)),
);
const writeOnly = process.argv.includes("--write-only");
const gradeOnly = process.argv.includes("--grade-only");
const workers = Number(arg("--workers") ?? 3);
if (process.argv.includes("--fresh")) await rm(RAW, { recursive: true, force: true });
await mkdir(RAW, { recursive: true });

const model = gradeOnly ? undefined : localModel().model;
const rawFile = (e: Entry) => join(RAW, `${slug(e.pr)}.json`);
const saved = async (e: Entry) =>
  existsSync(rawFile(e)) ? (JSON.parse(await readFile(rawFile(e), "utf8")) as Written) : undefined;
const save = (w: Written) => writeFile(rawFile(w), `${JSON.stringify(w, null, 2)}\n`);

async function write(e: Entry): Promise<void> {
  if (!model || (await saved(e))) return;
  const { owner, repo, number } = parseSpec(e.pr);
  const ctx = await gatherContext(localOctokit(), owner, repo, number);
  const t0 = performance.now();
  const waits = model.retried?.length ?? 0;
  const res = await generateScript(model, ctx).finally(() => {
    for (const w of model.retried?.slice(waits) ?? []) console.log(`${e.pr}: ${w}`);
  });
  const seconds = Math.round((performance.now() - t0) / 1000);
  if (model.switched) throw new Error(`${model.name} wrote it because ${model.switched}`);
  await save({
    ...e,
    writer: model.name,
    files: ctx.files.length,
    shape: ctx.shape,
    turns: res.turns,
    cut: res.cut.length,
    seconds,
    drafts: res.drafts,
    words: narrationWords(res.script),
    script: res.script,
  });
  console.log(`${e.pr}: written by ${model.name} in ${seconds} s, ${res.turns} turns`);
}

async function grade(e: Entry): Promise<void> {
  const w = await saved(e);
  if (!w || w.judgement) return;
  const { owner, repo, number } = parseSpec(e.pr);
  const ctx = await gatherContext(localOctokit(), owner, repo, number);
  const result: Result = { ...w, judgement: await judge(ctx, w.script) };
  await writeFile(join(DIR, `${slug(e.pr)}.md`), report(result, scriptMarkdown(e.pr, e.title, w)));
  await save(result);
  console.log(
    `${e.pr}: accuracy ${result.judgement.accuracy}, clarity ${result.judgement.clarity}`,
  );
}

async function one(e: Entry): Promise<void> {
  if (!gradeOnly) await write(e);
  if (!writeOnly) await grade(e);
}

/** The script with the judge's findings under it. */
function report(r: Result, script: string): string {
  const j = r.judgement;
  const text = new Map(statements(r.script).map((s) => [s.id, s.text]));
  const found = j.verdicts.filter((v) => v.verdict !== "supported");
  const lines = [script, "---", "", "# Judge", ""];
  lines.push(`Accuracy **${j.accuracy}**: ${j.accuracyWhy}`, "");
  lines.push(`Clarity **${j.clarity}**: ${j.clarityWhy}`, "", `Left out: ${j.missed}`, "");
  for (const v of found)
    lines.push(`- **${v.verdict}** (${v.id}) "${text.get(v.id) ?? ""}"`, `  ${v.why}`);
  return `${lines.join("\n")}\n`;
}

if (!process.argv.includes("--report")) {
  const queue = [...entries];
  const worker = async () => {
    for (let e = queue.shift(); e; e = queue.shift()) {
      const entry = e;
      await one(entry).catch((err: Error) => console.error(`${entry.pr} FAILED: ${err.message}`));
    }
  };
  await Promise.all(Array.from({ length: workers }, worker));
}
if (writeOnly) process.exit(0);

const results: Result[] = [];
for (const e of entries) {
  const w = await saved(e);
  if (w?.judgement) results.push(w as Result);
}
const writers = [...new Set(results.map((r) => r.writer ?? "claude-opus-5-5"))].join(", ");
const mean = (f: (r: Result) => number) => results.reduce((n, r) => n + f(r), 0) / results.length;
const all = results.flatMap((r) => r.judgement.verdicts);
const share = (v: string) => {
  const n = all.filter((x) => x.verdict === v).length;
  return `${n} (${((n / all.length) * 100).toFixed(1)}%)`;
};
const not = (r: Result) => r.judgement.verdicts.filter((v) => v.verdict !== "supported");
const md = [
  "# Eval: 20 real pull requests",
  "",
  `Writer: ${writers}. Judge: ${JUDGE_MODEL}, which rules on every statement against the full diff.`,
  "PRs are picked by the rule in `eval/select.ts`. Rerun with `node eval/run.ts --fresh`.",
  "",
  `**Accuracy ${mean((r) => r.judgement.accuracy).toFixed(2)} / 5. Clarity ${mean((r) => r.judgement.clarity).toFixed(2)} / 5.** ${results.length} of ${entries.length} PRs graded.`,
  "",
  `Of ${all.length} statements: supported ${share("supported")}, imprecise ${share("imprecise")}, unsupported ${share("unsupported")}, wrong ${share("wrong")}.`,
  "",
  "| PR | Lines | Files | Accuracy | Clarity | Not fully supported | Drafts | Seconds |",
  "|---|---|---|---|---|---|---|---|",
  ...results.map((r) => {
    const bad = not(r);
    const kinds = ["wrong", "unsupported", "imprecise"]
      .map((k) => [k, bad.filter((v) => v.verdict === k).length] as const)
      .filter(([, n]) => n > 0)
      .map(([k, n]) => `${n} ${k}`);
    const list = `${kinds.join(", ") || "none"} of ${r.judgement.verdicts.length}`;
    return `| [${r.pr}](${slug(r.pr)}.md) | ${r.lines} | ${r.files} | ${r.judgement.accuracy} | ${r.judgement.clarity} | ${list} | ${r.turns}${r.cut ? `, ${r.cut} cut` : ""} | ${r.seconds} |`;
  }),
  "",
];
await writeFile(join(DIR, "results.md"), md.join("\n"));
console.log(md.slice(5, 8).join("\n"));
