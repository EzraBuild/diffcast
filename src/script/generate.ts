import { formatContext, type PromptContext } from "../context/format.ts";
import type { PullRequestContext } from "../context/types.ts";
import type { ScriptModel } from "./models/types.ts";
import { repairPrompt, SYSTEM_PROMPT, userPrompt } from "./prompt.ts";
import { Script, scriptJsonSchema } from "./schema.ts";
import { validateScript } from "./validate.ts";

export interface GenerateResult {
  script: Script;
  prompt: PromptContext;
  attempts: number;
  /** Problems still present after the repair attempt. Empty means the script passed. */
  errors: string[];
  firstErrors: string[];
  costUsd: number;
}

export class ScriptError extends Error {
  readonly errors: string[];
  constructor(message: string, errors: string[]) {
    super(message);
    this.errors = errors;
  }
}

/** Asks the model for a script, checks it, and gives it one chance to fix what failed. */
export async function generateScript(
  model: ScriptModel,
  ctx: PullRequestContext,
  opts: { maxRepairs?: number } = {},
): Promise<GenerateResult> {
  const prompt = formatContext(ctx);
  const jsonSchema = scriptJsonSchema();
  let costUsd = 0;
  let res = await model.generate({
    system: SYSTEM_PROMPT,
    prompt: userPrompt(prompt.text),
    jsonSchema,
  });
  costUsd += res.costUsd ?? 0;
  let parsed = Script.safeParse(res.object);
  let errors = parsed.success
    ? validateScript(parsed.data, ctx, prompt)
    : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
  const firstErrors = errors;
  let attempts = 1;
  const maxRepairs = opts.maxRepairs ?? 1;
  while (errors.length > 0 && attempts <= maxRepairs) {
    res = await model.generate({
      system: SYSTEM_PROMPT,
      prompt: repairPrompt(prompt.text, res.object, errors),
      jsonSchema,
    });
    costUsd += res.costUsd ?? 0;
    attempts++;
    parsed = Script.safeParse(res.object);
    errors = parsed.success
      ? validateScript(parsed.data, ctx, prompt)
      : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
  }
  if (!parsed.success) throw new ScriptError("The model did not return a valid scene list", errors);
  return { script: parsed.data, prompt, attempts, errors, firstErrors, costUsd };
}
