import type { FileChange, Hunk, PrShape } from "./types.ts";

const KIND_WEIGHT = {
  source: 1,
  test: 0.55,
  config: 0.5,
  ci: 0.45,
  docs: 0.4,
  other: 0.5,
} as const;
const PUBLIC_API =
  /^\s*(export\s|pub\s|public\s|def\s+[a-zA-Z]|func\s+(\([^)]*\)\s*)?[A-Z]|class\s|interface\s|type\s+[A-Z]|module\.exports)/;
const SENSITIVE =
  /\b(auth|token|password|secret|permission|role|sql|query|crypt|session|cookie|csrf|cors|sanitiz|escape)/i;

function words(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 3),
  );
}

/** Importance of a hunk: bigger, source, public API and on-topic hunks rank higher. */
export function scoreHunk(hunk: Hunk, file: FileChange, prTitle: string): number {
  const changed = hunk.additions + hunk.deletions;
  let score = Math.log2(1 + changed) * KIND_WEIGHT[file.kind];
  const changedText = hunk.lines
    .filter((l) => l.kind !== "ctx")
    .map((l) => l.text)
    .join("\n");
  if (file.status === "added") score += 0.3;
  if (changedText.split("\n").some((l) => PUBLIC_API.test(l))) score += 0.4;
  if (SENSITIVE.test(changedText)) score += 0.2;
  if (hunk.additions === 0) score -= 0.3;
  const title = words(prTitle);
  const hits = [...words(`${file.path} ${changedText}`)].filter((w) => title.has(w)).length;
  score += Math.min(0.9, hits * 0.3);
  return Number(score.toFixed(3));
}

export const HUGE_LINES = 1500;
export const HUGE_FILES = 40;

export function classifyShape(files: FileChange[]): PrShape {
  if (files.length === 0) return "empty";
  const kept = files.filter((f) => !f.skipped);
  if (kept.length === 0) {
    if (files.every((f) => f.skipped === "lockfile")) return "lockfile-only";
    if (files.every((f) => f.skipped === "binary")) return "binary-only";
    if (files.some((f) => f.skipped === "lockfile")) return "lockfile-only";
    return "binary-only";
  }
  if (kept.every((f) => f.kind === "docs")) return "docs-only";
  const lines = kept.reduce((n, f) => n + f.additions + f.deletions, 0);
  if (lines > HUGE_LINES || kept.length > HUGE_FILES) return "huge";
  return "normal";
}
