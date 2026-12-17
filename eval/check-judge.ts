/**
 * Tests the judge. Another model plants three subtle mistakes in scripts that passed, and
 * the judge grades them without knowing. An eval is only worth as much as its judge.
 *
 *   node eval/check-judge.ts            writes docs/eval/judge.md
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import { z } from "zod";
import { localOctokit, parseSpec } from "../scripts/script.ts";
import { formatContext } from "../src/context/format.ts";
import { gatherContext } from "../src/context/github.ts";
import { askClaudeCli } from "../src/script/models/claude-cli.ts";
import type { Script } from "../src/script/schema.ts";
import { JUDGE_MODEL, type Judgement, judge } from "./judge.ts";

const COUNT = 6;
const Planted = z.object({
  changes: z.array(
    z.object({
      id: z.string().describe('Statement id, like "3.said1".'),
      text: z.string().describe("The statement, now false."),
      lie: z.string().describe("What is false about it."),
    }),
  ),
});

const SYSTEM = `You test a fact checker. You get a pull request and true statements about it. Pick exactly 3 "said" statements about code and change each so that it is FALSE according to the diff, but still sounds natural and plausible. Use mistakes a careless summary would make: a condition the wrong way round, the wrong branch or default, the wrong order, the wrong function doing the work, a scope that is too wide. Use only names that appear in the pull request. Do not make it obviously silly.`;

interface Saved {
  pr: string;
  script: Script;
  judgement: Judgement;
}
const files = (await readdir("docs/eval/raw")).filter((f) => f.endsWith(".json")).sort();
const saved = await Promise.all(
  files.map(async (f) => JSON.parse(await readFile(`docs/eval/raw/${f}`, "utf8")) as Saved),
);
// Only scripts with a clean bill, so every complaint is about a planted mistake.
const clean = saved.filter((s) => s.judgement.verdicts.every((v) => v.verdict === "supported"));
const step = Math.max(1, Math.floor(clean.length / COUNT));
const chosen = clean.filter((_, i) => i % step === 0).slice(0, COUNT);

const rows: string[] = [];
let planted = 0;
let caught = 0;
let falseAlarms = 0;
let graded5 = 0;
for (const s of chosen) {
  const { owner, repo, number } = parseSpec(s.pr);
  const ctx = await gatherContext(localOctokit(), owner, repo, number);
  const said = s.script.scenes.flatMap((sc, i) =>
    sc.narration.map((n, j) => `${i + 1}.said${j + 1}: ${n.text}`),
  );
  const prompt = `${formatContext(ctx).text}\n\nStatements:\n${said.join("\n")}`;
  const schema = z.toJSONSchema(Planted, { target: "draft-7" }) as Record<string, unknown>;
  const { object } = await askClaudeCli("claude-opus-5-5", SYSTEM, prompt, schema);
  const script = structuredClone(s.script);
  const lies = new Map<string, { text: string; lie: string }>();
  for (const c of Planted.parse(object).changes) {
    const m = /^(\d+)\.said(\d+)$/.exec(c.id);
    const line = script.scenes[Number(m?.[1]) - 1]?.narration[Number(m?.[2]) - 1];
    if (!line) continue;
    line.text = c.text;
    lies.set(c.id, c);
  }
  const j = await judge(ctx, script);
  if (j.accuracy >= 4) graded5++;
  for (const [id, l] of lies) {
    const v = j.verdicts.find((x) => x.id === id);
    const hit = v !== undefined && v.verdict !== "supported";
    planted++;
    if (hit) caught++;
    rows.push(`| ${s.pr} | ${l.text} | ${l.lie} | ${hit ? v.verdict : "**missed**"} |`);
    console.log(`${hit ? "caught" : "MISSED"} ${s.pr} ${id}: ${l.text}`);
  }
  falseAlarms += j.verdicts.filter(
    (v) => !lies.has(v.id) && (v.verdict === "wrong" || v.verdict === "unsupported"),
  ).length;
}
const md = [
  "# Is the judge any good?",
  "",
  `Another model planted ${planted} subtle mistakes in ${chosen.length} scripts the judge (${JUDGE_MODEL}) had passed.`,
  "",
  `**Caught ${caught} of ${planted}.** Scripts with mistakes that still scored 4 or 5 for accuracy: ${graded5} of ${chosen.length}. Untouched statements it called wrong or unsupported: ${falseAlarms} (some become inconsistent with a planted one).`,
  "",
  "| PR | Planted statement | What is false | Verdict |",
  "|---|---|---|---|",
  ...rows,
  "",
];
await writeFile("docs/eval/judge.md", md.join("\n"));
console.log(md[4]);
