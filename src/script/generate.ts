import { formatContext, type PromptContext } from "../context/format.ts";
import type { PullRequestContext } from "../context/types.ts";
import type { ScriptModel, Usage } from "./models/types.ts";
import { repairFeedback, SYSTEM_PROMPT, TASK, wrapContext } from "./prompt.ts";
import { Script } from "./schema.ts";
import { normalizeScript, type Problem, pruneScript, validateScript } from "./validate.ts";

export interface GenerateResult {
  script: Script;
  prompt: PromptContext;
  turns: number;
  usage: Usage;
  /** What each turn got wrong, for the log and the eval. The last is empty when all passed. */
  history: string[][];
  /** How long each turn took and what it wrote, thinking included, to see where time went. */
  drafts: Draft[];
  /** Claims cut because they still failed after the repairs. */
  cut: string[];
}

export interface Draft {
  seconds: number;
  outputTokens: number;
  /**
   * When the first script text arrived, if the model streams. A thinking model writes
   * nothing before it has finished thinking, so this tells thinking from waiting.
   */
  began?: number;
}

export class ScriptError extends Error {
  override readonly name = "ScriptError";
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`The script did not pass the accuracy checks: ${problems.slice(0, 3).join("; ")}`);
    this.problems = problems;
  }
}

/** One line per turn for the log: its time, its tokens, and what the checks found. */
export function draftLines(res: Pick<GenerateResult, "history" | "drafts">): string[] {
  return res.history.flatMap((problems, i) => {
    const d = res.drafts[i];
    const began = d?.began === undefined ? "" : ` (script began at ${d.began} s)`;
    const took = d ? `${d.seconds} s${began}, ${d.outputTokens} tokens out, ` : "";
    const n = problems.length;
    const found = n === 0 ? "passed" : n === 1 ? "1 problem" : `${n} problems`;
    return [`  draft ${i + 1}: ${took}${found}`, ...problems.map((p) => `    ${p}`)];
  });
}

/**
 * Asks the model for a script and checks every claim against the PR. It gets `maxRepairs`
 * turns to fix what fails. Whatever still fails is cut, and the rest must pass on its own.
 */
export async function generateScript(
  model: ScriptModel,
  ctx: PullRequestContext,
  opts: {
    maxRepairs?: number;
    /** Each draft as it is written (`done` false) and when it is complete (`done` true). */
    onDraft?: (draft: unknown, done: boolean) => void;
  } = {},
): Promise<GenerateResult> {
  const { onDraft } = opts;
  const maxTurns = 1 + (opts.maxRepairs ?? 2);
  const prompt = formatContext(ctx);
  const base = { system: SYSTEM_PROMPT, context: wrapContext(prompt.text), task: TASK };
  const usage: Usage = { inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
  const history: string[][] = [];
  const drafts: GenerateResult["drafts"] = [];

  /** The draft with the fewest problems; a repair can make things worse. */
  let best: { script: Script; problems: Problem[] } | undefined;
  let previous: { output: unknown; feedback: string } | undefined;
  for (let turn = 1; turn <= maxTurns; turn++) {
    let res: Awaited<ReturnType<ScriptModel["generate"]>>;
    const t0 = performance.now();
    const seconds = () => Math.round((performance.now() - t0) / 100) / 10;
    let began: number | undefined;
    const watch = (draft: unknown) => {
      began ??= seconds();
      onDraft?.(draft, false);
    };
    const draft = (outputTokens: number): Draft =>
      began === undefined
        ? { seconds: seconds(), outputTokens }
        : { seconds: seconds(), outputTokens, began };
    try {
      res = await model.generate(previous ? { ...base, previous } : base, watch);
    } catch (err) {
      drafts.push(draft(0));
      // A failed repair turn (rate limit, timeout) still leaves an earlier draft to prune.
      if (!best) throw err;
      history.push([`turn ${turn} failed: ${err instanceof Error ? err.message : String(err)}`]);
      break;
    }
    onDraft?.(res.object, true);
    drafts.push(draft(res.usage.outputTokens));
    usage.inputTokens += res.usage.inputTokens;
    usage.outputTokens += res.usage.outputTokens;
    usage.cachedTokens += res.usage.cachedTokens;

    const parsed = Script.safeParse(res.object);
    const script = parsed.success ? normalizeScript(parsed.data, prompt) : undefined;
    const problems: Problem[] = script
      ? validateScript(script, ctx, prompt)
      : (parsed.error?.issues ?? []).map((i) => ({
          message: `${i.path.join(".")}: ${i.message}`,
        }));
    const messages = problems.map((p) => p.message);
    history.push(messages);
    if (script) {
      if (problems.length === 0)
        return { script, prompt, turns: turn, usage, history, drafts, cut: [] };
      if (!best || problems.length < best.problems.length) best = { script, problems };
    }
    previous = { output: res.object, feedback: repairFeedback(messages) };
  }

  // Cut what still fails. Cutting can leave new gaps (a code scene whose only citing
  // sentence went), so repeat until nothing changes.
  if (best) {
    const cut = best.problems.map((p) => p.message);
    let script: Script | undefined = best.script;
    let problems = best.problems;
    for (let round = 0; script && problems.length && round < 5; round++) {
      script = pruneScript(script, problems);
      problems = script ? validateScript(script, ctx, prompt) : problems;
      if (script) cut.push(...problems.map((p) => p.message));
    }
    if (script && problems.length === 0)
      return {
        script,
        prompt,
        turns: history.length,
        usage,
        history,
        drafts,
        cut: [...new Set(cut)],
      };
  }
  throw new ScriptError(best?.problems.map((p) => p.message) ?? history.at(-1) ?? []);
}
