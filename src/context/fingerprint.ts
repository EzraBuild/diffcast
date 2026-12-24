import { createHash } from "node:crypto";
import type { PullRequestContext } from "./types.ts";

/**
 * A short hash of what a video describes: the PR's title and text, its linked issue, and
 * every change, plus `settings` (version, voice, theme, model). Commit messages, CI and the
 * head commit are left out: a merge from main or a finished check changes none of what the
 * video says.
 */
export function fingerprint(ctx: PullRequestContext, settings: string): string {
  const files = ctx.files.map((f) => ({
    path: f.path,
    from: f.previousPath ?? "",
    status: f.status,
    skipped: f.skipped ?? "",
    size: [f.additions, f.deletions],
    hunks: f.hunks.map((h) => h.lines.map((l) => `${l.kind}${l.text}`)),
  }));
  const issue = ctx.linkedIssue ? [ctx.linkedIssue.title, ctx.linkedIssue.body] : [];
  const what = JSON.stringify({ settings, title: ctx.title, body: ctx.body, issue, files });
  return createHash("sha256").update(what).digest("hex").slice(0, 32);
}
