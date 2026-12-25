import { readFileSync } from "node:fs";
import { data, Evaluator, Lexer, Parser } from "@actions/expressions";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

/** Evaluates a workflow expression with GitHub's own evaluator. */
function evaluate(source: string, ctx: Record<string, unknown>): data.ExpressionData {
  const expr = source.trim().replace(/^\$\{\{|\}\}$/g, "");
  const { tokens } = new Lexer(expr).lex();
  const tree = new Parser(tokens, Object.keys(ctx), []).parse();
  const toData = (v: unknown): data.ExpressionData => {
    if (v === null || v === undefined) return new data.Null();
    if (Array.isArray(v)) return new data.Array(...v.map(toData));
    if (typeof v === "object")
      return new data.Dictionary(
        ...Object.entries(v).map(([key, value]) => ({ key, value: toData(value) })),
      );
    if (typeof v === "number") return new data.NumberData(v);
    if (typeof v === "boolean") return new data.BooleanData(v);
    return new data.StringData(String(v));
  };
  const context = new data.Dictionary(
    ...Object.entries(ctx).map(([key, value]) => ({ key, value: toData(value) })),
  );
  return new Evaluator(tree, context).evaluate();
}

const REPO = "acme/api";
const pr = (action: string, labels: string[], o: { fork?: boolean; label?: string } = {}) => ({
  event_name: "pull_request",
  repository: REPO,
  run_id: 999,
  event: {
    action,
    ...(o.label ? { label: { name: o.label } } : {}),
    pull_request: {
      number: 7,
      labels: labels.map((name) => ({ name })),
      head: { repo: { full_name: o.fork ? "mallory/api" : REPO } },
    },
  },
});
const comment = (body: string, association = "MEMBER") => ({
  event_name: "issue_comment",
  repository: REPO,
  run_id: 999,
  event: {
    action: "created",
    issue: { number: 7, pull_request: { url: "x" } },
    comment: { body, author_association: association },
  },
});

/** [what happens, the event, makes a video, the job starts] */
const CASES: Array<[string, Record<string, unknown>, boolean, boolean]> = [
  ["push to a labelled PR", pr("synchronize", ["diffcast"]), true, true],
  ["the label is added", pr("labeled", ["diffcast"], { label: "diffcast" }), true, true],
  ["a member comments /diffcast", comment("/diffcast"), true, true],
  ["a member comments /diffcast with words", comment("/diffcast please"), true, true],
  ["push to an unlabelled PR", pr("synchronize", []), false, false],
  ["an unlabelled PR is marked ready", pr("ready_for_review", []), false, false],
  ["another label is added", pr("labeled", ["diffcast"], { label: "bug" }), false, false],
  // These start the job, which then explains or checks, but they must never cancel a video.
  ["push to a labelled fork PR", pr("synchronize", ["diffcast"], { fork: true }), false, true],
  ["a member comments /diffcasting", comment("/diffcasting is slow"), false, true],
  ["an outsider comments /diffcast", comment("/diffcast", "CONTRIBUTOR"), false, true],
  ["someone comments something else", comment("LGTM"), false, false],
  // Keeps the voice model cached: starts the job, never makes a video or cancels one.
  [
    "the weekly schedule",
    { event_name: "schedule", repository: REPO, run_id: 999, event: {} },
    false,
    true,
  ],
];

describe.each(["examples/diffcast.yml", ".github/workflows/diffcast.yml"])("%s", (file) => {
  const wf = parse(readFileSync(file, "utf8")) as {
    concurrency: { group: string; "cancel-in-progress": boolean };
    jobs: { diffcast: { if: string } };
  };

  it.each(CASES)("%s", (_, github, video, starts) => {
    const ctx = { github, inputs: {} };
    const group = evaluate(wf.concurrency.group, ctx).coerceString();
    expect(group).toBe(video ? "diffcast-7" : "diffcast-skip-999");
    // GitHub's own truthiness decides, so ask the evaluator rather than JavaScript.
    const runs = evaluate(`(${wf.jobs.diffcast.if}) && 'yes' || 'no'`, ctx).coerceString();
    expect(runs).toBe(starts ? "yes" : "no");
  });

  it("runs on a schedule, which keeps the voice model cached", () => {
    expect(Object.keys((parse(readFileSync(file, "utf8")) as { on: object }).on)).toContain(
      "schedule",
    );
  });

  it("cancels the old video when a new one starts", () => {
    expect(wf.concurrency["cancel-in-progress"]).toBe(true);
  });
});

describe("examples/diffcast.yml without a PR", () => {
  it("starts from Run workflow, to cache the voice model, without cancelling a video", () => {
    const wf = parse(readFileSync("examples/diffcast.yml", "utf8")) as {
      concurrency: { group: string };
      jobs: { diffcast: { if: string } };
    };
    const github = {
      event_name: "workflow_dispatch",
      repository: REPO,
      run_id: 999,
      event: { inputs: {} },
    };
    const ctx = { github, inputs: {} };
    expect(evaluate(wf.concurrency.group, ctx).coerceString()).toBe("diffcast-skip-999");
    expect(evaluate(`(${wf.jobs.diffcast.if}) && 'yes' || 'no'`, ctx).coerceString()).toBe("yes");
  });
});
