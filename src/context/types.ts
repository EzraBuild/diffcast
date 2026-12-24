export type LineKind = "add" | "del" | "ctx";

export interface HunkLine {
  kind: LineKind;
  text: string;
  oldNo?: number;
  newNo?: number;
}

export type FileStatus = "added" | "modified" | "removed" | "renamed";

export interface Hunk {
  /** Stable id the script cites, like "h3". */
  id: string;
  file: string;
  header: string;
  lines: HunkLine[];
  additions: number;
  deletions: number;
  /** Importance; higher is more worth showing. */
  score: number;
  /** A little unchanged code around the hunk, for the most important hunks only. */
  around?: { before: string[]; after: string[] };
}

export type SkipReason =
  | "lockfile"
  | "generated"
  | "vendored"
  | "binary"
  /** May hold secrets (.env, private keys): never sent to the model or shown. */
  | "sensitive"
  /** GitHub left the diff out because it is too big. */
  | "too-large"
  /** Nothing to show: a rename, a mode change or an empty file. */
  | "no-patch";

export type FileKind = "source" | "test" | "docs" | "config" | "ci" | "other";

export interface FileChange {
  path: string;
  previousPath?: string;
  status: FileStatus;
  additions: number;
  deletions: number;
  language: string;
  kind: FileKind;
  skipped?: SkipReason;
  hunks: Hunk[];
}

export type PrShape =
  | "normal"
  | "huge"
  | "docs-only"
  | "lockfile-only"
  | "binary-only"
  /** Every file was skipped, for mixed or other reasons. */
  | "nothing-to-show"
  | "empty";

export interface PullRequestContext {
  repo: string;
  number: number;
  title: string;
  body: string;
  author: string;
  baseRef: string;
  headRef: string;
  headSha: string;
  isFork: boolean;
  isPrivate: boolean;
  commits: string[];
  linkedIssue?: { number: number; title: string; body: string };
  ci?: { passed: number; failed: number; pending: number; failedNames: string[] };
  files: FileChange[];
  /** GitHub's count of changed files. Only the first 300 are in `files`. */
  changedFiles?: number;
  additions: number;
  deletions: number;
  shape: PrShape;
  /** Things that could not be read (missing permission, too many files), for the log. */
  notes: string[];
}

/** How many files the PR changes, including any past the 300 that were read. */
export const fileCount = (ctx: Pick<PullRequestContext, "files" | "changedFiles">) =>
  Math.max(ctx.changedFiles ?? 0, ctx.files.length);
