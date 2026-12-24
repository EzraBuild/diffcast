import type { SKRSContext2D } from "@napi-rs/canvas";
import type { PromptContext } from "../../context/format.ts";
import type { PullRequestContext } from "../../context/types.ts";
import type { PreviewShots } from "../../preview/capture.ts";
import type { Palette } from "../theme.ts";
import type { TimedScene } from "../timeline.ts";

export interface SceneInput {
  timed: TimedScene;
  ctx: PullRequestContext;
  shown: PromptContext;
  palette: Palette;
  preview?: PreviewShots | undefined;
}

/** Draws one moment of a scene, `t` seconds after it starts, on top of the frame. */
export type DrawScene = (ctx: SKRSContext2D, t: number) => void;

/** Does the slow work once (highlighting, layout) and returns the per-frame drawing. */
export type PrepareScene = (input: SceneInput) => DrawScene | Promise<DrawScene>;

const SOURCE_NAMES: Record<string, string> = {
  pr: "PR description",
  issue: "linked issue",
  commits: "commit messages",
  ci: "CI status",
};

/** Where a claim comes from, as shown on screen: "src/login.ts:12" or "PR description". */
export function sourceLabel(ref: string, shown: PromptContext): string | undefined {
  const named = SOURCE_NAMES[ref];
  if (named) return named;
  const s = shown.shown.get(ref);
  if (!s) return undefined;
  // A line in the new file: the first added row, else the nearest row that still exists.
  // A removed row's number is from the old file, and points at the wrong code.
  const added = s.rows.find((r) => r.kind === "add");
  const line =
    added?.newNo ??
    s.rows.find((r) => r.newNo !== undefined)?.newNo ??
    s.rows.find((r) => r.oldNo !== undefined)?.oldNo;
  return line ? `${s.hunk.file}:${line}` : s.hunk.file;
}
