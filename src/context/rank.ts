import type { FileChange, Hunk, PrShape } from "./types.ts";

const KIND_WEIGHT = {
  source: 1,
  test: 0.45,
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
  let score = Math.log2(1 + changed);
  const changedText = hunk.lines
    .filter((l) => l.kind !== "ctx")
    .map((l) => l.text)
    .join("\n");
  if (file.status === "added") score += 0.3;
  if (changedText.split("\n").some((l) => PUBLIC_API.test(l))) score += 0.4;
  if (SENSITIVE.test(changedText)) score += 0.2;
  if (hunk.additions === 0) score -= 0.3;
  if (file.status === "removed") score *= 0.4;
  const title = words(prTitle);
  const hits = [...words(`${file.path} ${changedText}`)].filter((w) => title.has(w)).length;
  score += Math.min(0.9, hits * 0.3);
  // Weigh the total, not just the size, so a test never outranks the fix it covers
  // because it repeats the title's words.
  return Number((Math.max(0, score) * KIND_WEIGHT[file.kind]).toFixed(3));
}

/** Each further hunk from a file already picked counts for this much less. */
const SAME_FILE = 0.85;

/**
 * Picks hunks by importance until `budget` is spent. Later hunks of the same file count
 * for less, so one long file does not push every other file out of a huge PR.
 */
export function pickHunks(hunks: Hunk[], budget: number, cost: (h: Hunk) => number): Set<string> {
  const queues = [...Map.groupBy(hunks, (h) => h.file).values()].map((q) =>
    q.toSorted((a, b) => b.score - a.score),
  );
  const order = queues
    .flatMap((q) => q.map((h, i) => ({ h, value: h.score * SAME_FILE ** i })))
    .sort((a, b) => b.value - a.value);
  const picked = new Set<string>();
  let used = 0;
  for (const { h } of order) {
    const c = cost(h);
    // Always show at least one hunk, even one bigger than the budget.
    if (used + c > budget && picked.size > 0) continue;
    picked.add(h.id);
    used += c;
  }
  return picked;
}

export const HUGE_LINES = 1500;
export const HUGE_FILES = 40;

export function classifyShape(files: FileChange[]): PrShape {
  if (files.length === 0) return "empty";
  const kept = files.filter((f) => !f.skipped);
  if (kept.length === 0) {
    if (files.every((f) => f.skipped === "lockfile")) return "lockfile-only";
    if (files.every((f) => f.skipped === "binary")) return "binary-only";
    return "nothing-to-show";
  }
  // Code GitHub sent without a diff (too large, or a rename) still changed.
  const hiddenCode = files.some(
    (f) => (f.skipped === "too-large" || f.skipped === "no-patch") && f.kind !== "docs",
  );
  if (kept.every((f) => f.kind === "docs") && !hiddenCode) return "docs-only";
  const lines = kept.reduce((n, f) => n + f.additions + f.deletions, 0);
  if (lines > HUGE_LINES || kept.length > HUGE_FILES) return "huge";
  return "normal";
}
