import { pickHunks } from "./rank.ts";
import { fileCount, type Hunk, type HunkLine, type PullRequestContext } from "./types.ts";

export interface ShownHunk {
  hunk: Hunk;
  /** Rows the model saw, numbered from 1. Code scenes may only focus these. */
  rows: HunkLine[];
  truncated: boolean;
}

export interface PromptContext {
  text: string;
  shown: Map<string, ShownHunk>;
  omitted: Hunk[];
  /** All text the model saw, for checking that quoted identifiers exist. */
  corpus: string;
}

export interface FormatOptions {
  /** Rough budget for the diff part, in characters (about 4 per token). */
  diffBudget?: number;
  maxRowsPerHunk?: number;
  maxBodyChars?: number;
}

/** Very long lines (inline data, minified code) are cut for the model; the video clips them too. */
const MAX_LINE = 240;
const clipLine = (s: string) => (s.length > MAX_LINE ? `${s.slice(0, MAX_LINE)} [...]` : s);

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}\n[...cut]` : s);

function renderRows(rows: HunkLine[]): string {
  return rows
    .map((l, i) => {
      const n = String(i + 1).padStart(3, " ");
      const sign = l.kind === "add" ? "+" : l.kind === "del" ? "-" : " ";
      return `${n} ${sign} ${clipLine(l.text)}`;
    })
    .join("\n");
}

function renderHunk(h: Hunk, rows: HunkLine[]): string {
  const out = [`\n### [ref: ${h.id}] ${h.file} ${h.header}`];
  if (h.around?.before.length)
    out.push("(unchanged code above)", ...h.around.before.map((l) => `      ${clipLine(l)}`));
  out.push(renderRows(rows));
  if (h.around?.after.length)
    out.push("(unchanged code below)", ...h.around.after.map((l) => `      ${clipLine(l)}`));
  return out.join("\n");
}

/** Renders the PR for the model: metadata first, then the most important hunks within budget. */
export function formatContext(ctx: PullRequestContext, opts: FormatOptions = {}): PromptContext {
  const diffBudget = opts.diffBudget ?? 48_000;
  const maxRows = opts.maxRowsPerHunk ?? 80;
  const maxBody = opts.maxBodyChars ?? 4_000;

  const parts: string[] = [];
  parts.push(`# Pull request ${ctx.repo}#${ctx.number}`);
  parts.push(`Title: ${ctx.title}`);
  parts.push(
    `Author: ${ctx.author} | ${ctx.headRef} -> ${ctx.baseRef} | ${fileCount(ctx)} files, +${ctx.additions} -${ctx.deletions}`,
  );
  parts.push(
    `\n## PR description [ref: pr]\n${ctx.body.trim() ? clip(ctx.body.trim(), maxBody) : "(empty)"}`,
  );
  if (ctx.linkedIssue) {
    const i = ctx.linkedIssue;
    parts.push(
      `\n## Linked issue #${i.number} [ref: issue]\n${i.title}\n\n${clip(i.body.trim(), 2_000)}`,
    );
  }
  if (ctx.commits.length) {
    const msgs = ctx.commits.map((c) => `- ${clip(c, 400).replace(/\n+/g, " / ")}`);
    parts.push(`\n## Commit messages [ref: commits]\n${msgs.join("\n")}`);
  }
  if (ctx.ci) {
    const c = ctx.ci;
    const failed = c.failedNames.length ? ` (failed: ${c.failedNames.join(", ")})` : "";
    parts.push(
      `\n## CI status [ref: ci]\n${c.passed} passed, ${c.failed} failed, ${c.pending} pending${failed}`,
    );
  }

  const cut = fileCount(ctx) > ctx.files.length;
  parts.push(
    cut
      ? `\n## Files changed (the first ${ctx.files.length} of ${fileCount(ctx)}; the rest were not read)`
      : "\n## Files changed",
  );
  for (const f of ctx.files) {
    const note = f.skipped ? ` (not shown: ${f.skipped})` : "";
    const moved = f.previousPath ? ` (from ${f.previousPath})` : "";
    parts.push(`- ${f.path}${moved} [${f.status}, +${f.additions} -${f.deletions}]${note}`);
  }

  // Pick hunks by importance until the budget is spent, then print them in file order.
  const all = ctx.files.flatMap((f) => f.hunks);
  const picked = pickHunks(all, diffBudget, (h) => renderHunk(h, h.lines.slice(0, maxRows)).length);

  const shown = new Map<string, ShownHunk>();
  const omitted: Hunk[] = [];
  parts.push("\n## Diff hunks (rows are numbered; + added, - removed)");
  for (const h of all) {
    if (!picked.has(h.id)) {
      omitted.push(h);
      continue;
    }
    const rows = h.lines.slice(0, maxRows);
    const truncated = h.lines.length > maxRows;
    shown.set(h.id, { hunk: h, rows, truncated });
    parts.push(renderHunk(h, rows));
    if (truncated) parts.push(`[${h.lines.length - maxRows} more rows not shown]`);
  }
  if (omitted.length) {
    parts.push("\n## Files with more changes than shown (you may mention them only by file name)");
    const byFile = [...Map.groupBy(omitted, (h) => h.file)];
    for (const [file, hunks] of byFile.slice(0, 40)) {
      const sum = (k: "additions" | "deletions") => hunks.reduce((n, h) => n + h[k], 0);
      parts.push(`- ${file}: ${hunks.length} more (+${sum("additions")} -${sum("deletions")})`);
    }
    if (byFile.length > 40) parts.push(`- and ${byFile.length - 40} more files`);
  }

  const text = parts.join("\n");
  return { text, shown, omitted, corpus: text };
}
