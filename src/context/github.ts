import type { Octokit } from "@octokit/rest";
import { fileKind, languageOf, skipReason } from "./classify.ts";
import { parsePatch } from "./diff.ts";
import { classifyShape, scoreHunk } from "./rank.ts";
import type { FileChange, FileStatus, PullRequestContext } from "./types.ts";

const MAX_FILES = 300;
const MAX_COMMITS = 50;
const MAX_PATCH_LINES = 1200;

const LINKED_ISSUE = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+#(\d+)\b/i;

export function linkedIssueNumber(body: string): number | undefined {
  const m = LINKED_ISSUE.exec(body);
  return m ? Number(m[1]) : undefined;
}

function toStatus(s: string): FileStatus {
  if (s === "added" || s === "removed" || s === "renamed") return s;
  return "modified";
}

/** Reads everything the script needs about one pull request. */
export async function gatherContext(
  octokit: Octokit,
  owner: string,
  repo: string,
  number: number,
): Promise<PullRequestContext> {
  const { data: pr } = await octokit.pulls.get({ owner, repo, pull_number: number });
  const [rawFiles, rawCommits] = await Promise.all([
    octokit.paginate(octokit.pulls.listFiles, { owner, repo, pull_number: number, per_page: 100 }),
    octokit.paginate(octokit.pulls.listCommits, {
      owner,
      repo,
      pull_number: number,
      per_page: 100,
    }),
  ]);

  let hunkSeq = 0;
  const files: FileChange[] = rawFiles.slice(0, MAX_FILES).map((f) => {
    const change: FileChange = {
      path: f.filename,
      status: toStatus(f.status),
      additions: f.additions,
      deletions: f.deletions,
      language: languageOf(f.filename),
      kind: fileKind(f.filename),
      hunks: [],
    };
    if (f.previous_filename) change.previousPath = f.previous_filename;
    const skip = skipReason(f.filename);
    if (skip) change.skipped = skip;
    else if (!f.patch) change.skipped = f.additions + f.deletions > 0 ? "too-large" : "no-patch";
    else if (f.patch.split("\n").length > MAX_PATCH_LINES) change.skipped = "too-large";
    if (!change.skipped && f.patch) {
      change.hunks = parsePatch(f.patch).map((h) => {
        const hunk = {
          id: `h${++hunkSeq}`,
          file: f.filename,
          header: h.header,
          lines: h.lines,
          additions: h.lines.filter((l) => l.kind === "add").length,
          deletions: h.lines.filter((l) => l.kind === "del").length,
          score: 0,
        };
        hunk.score = scoreHunk(hunk, change, pr.title);
        return hunk;
      });
    }
    return change;
  });

  const ctx: PullRequestContext = {
    repo: `${owner}/${repo}`,
    number,
    title: pr.title,
    body: pr.body ?? "",
    author: pr.user?.login ?? "unknown",
    baseRef: pr.base.ref,
    headRef: pr.head.ref,
    headSha: pr.head.sha,
    isFork: (pr.head.repo?.full_name ?? "") !== pr.base.repo.full_name,
    isPrivate: pr.base.repo.private,
    commits: rawCommits.slice(-MAX_COMMITS).map((c) => c.commit.message.trim()),
    files,
    additions: pr.additions,
    deletions: pr.deletions,
    shape: classifyShape(files),
  };

  const issueNo = linkedIssueNumber(ctx.body);
  const [issue, ci] = await Promise.all([
    issueNo
      ? octokit.issues
          .get({ owner, repo, issue_number: issueNo })
          .then((r) => ({ number: issueNo, title: r.data.title, body: r.data.body ?? "" }))
          .catch(() => undefined)
      : undefined,
    octokit.checks
      .listForRef({ owner, repo, ref: pr.head.sha, per_page: 100 })
      .then((r) => {
        const runs = r.data.check_runs;
        const failed = runs.filter(
          (c) => c.conclusion === "failure" || c.conclusion === "timed_out",
        );
        return {
          passed: runs.filter((c) => c.conclusion === "success").length,
          failed: failed.length,
          pending: runs.filter((c) => c.status !== "completed").length,
          failedNames: failed.map((c) => c.name).slice(0, 5),
        };
      })
      .catch(() => undefined),
  ]);
  if (issue) ctx.linkedIssue = issue;
  if (ci) ctx.ci = ci;
  return ctx;
}
