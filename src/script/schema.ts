import { z } from "zod";

// Keep this schema plain. Claude's structured outputs reject minimum, maximum, minLength,
// maxItems and similar keywords with a 400, and z.number().int() adds minimum and maximum.
// Limits belong in the descriptions (for the model) and in validate.ts (for us).

/**
 * A ref is what a sentence is based on: a hunk id ("h3"), or "pr" (title and description),
 * "issue" (linked issue), "commits" or "ci".
 */
export const Ref = z
  .string()
  .describe('A hunk id like "h3", or one of "pr", "issue", "commits", "ci".');

export const Sentence = z.object({
  text: z
    .string()
    .describe("One short spoken sentence. Code identifiers in `backticks`, numbers as digits."),
  refs: z.array(Ref).describe("What this sentence is based on. At least one."),
});

export const SceneType = z.enum(["intro", "overview", "code", "diagram", "risks", "test"]);

export const Scene = z.object({
  type: SceneType,
  title: z.string().describe("On-screen headline, at most 6 words."),
  subtitle: z
    .string()
    .describe("Dimmed second phrase after the headline, at most 8 words, or empty."),
  hunk: z.string().describe('code: the hunk id on screen. Other scenes: "".'),
  focus: z
    .array(z.object({ from: z.number(), to: z.number() }))
    .describe(
      "code: row ranges to zoom into, in narration order, 1 to 3 ranges. Other scenes: [].",
    ),
  items: z
    .array(Sentence)
    .describe("risks: each risk. test: each step. Other scenes: []. Shown on screen, not spoken."),
  nodes: z
    .array(z.object({ id: z.string(), label: z.string() }))
    .describe("diagram: 2 to 6 boxes. Other scenes: []."),
  edges: z
    .array(z.object({ from: z.string(), to: z.string(), label: z.string() }))
    .describe("diagram: arrows between node ids. Other scenes: []."),
  narration: z.array(Sentence).describe("What the voice says during this scene, 1 to 3 sentences."),
});

export const Script = z.object({
  summary: z
    .string()
    .describe("One or two plain sentences for the PR comment: what changed and why."),
  scenes: z.array(Scene).describe("3 to 8 scenes. The first is the intro."),
});

export type Sentence = z.infer<typeof Sentence>;
export type Scene = z.infer<typeof Scene>;
export type Script = z.infer<typeof Script>;

export const scriptJsonSchema = (): Record<string, unknown> =>
  z.toJSONSchema(Script, { target: "draft-7" }) as Record<string, unknown>;
