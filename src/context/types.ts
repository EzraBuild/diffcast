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
}

export type SkipReason =
  "lockfile" | "generated" | "vendored" | "binary" | "too-large" | "no-patch";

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

export type FileKind = "source" | "test" | "docs" | "config" | "ci" | "other";

export type PrShape = "normal" | "huge" | "docs-only" | "lockfile-only" | "binary-only" | "empty";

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
  additions: number;
  deletions: number;
  shape: PrShape;
}
