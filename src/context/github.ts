import type { Octokit } from "@octokit/rest";
import { fileKind, holdsSecret, languageOf, skipReason } from "./classify.ts";
import { parsePatch, splitHunk } from "./diff.ts";
import { classifyShape, scoreHunk } from "./rank.ts";
import type { FileChange, FileStatus, Hunk, PullRequestContext } from "./types.ts";

const MAX_FILES = 300;
const MAX_COMMITS = 50;
/** Hunks that get surrounding code, and how many rows on each side. */
const AROUND_HUNKS = 5;
const AROUND_ROWS = 12;

// One way to match each kind of gap, so a long run of spaces can't make it slow.
const CLOSES = String.raw`\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)(?:\s*:\s*|\s+)`;
const ISSUE_REF = new RegExp(
  `${CLOSES}(?:https?://github\\.com/([\\w.-]+)/([\\w.-]+)/issues/(\\d+)|(?:([\\w.-]+)/([\\w.-]+))?#(\\d+))`,
  "i",
);

export interface IssueRef {
  owner: string;
  repo: string;
  number: number;
}

/** The issue a PR says it closes: `#12`, `owner/repo#12` or a full issue URL. */
export function linkedIssue(body: string, owner: string, repo: string): IssueRef | undefined {
  // The PR template's own examples sit in HTML comments; they are not real links.
  const m = ISSUE_REF.exec(body.slice(0, 20_000).replace(/<!--[\s\S]*?-->/g, ""));
  if (!m) return undefined;
  return {
    owner: m[1] ?? m[4] ?? owner,
    repo: m[2] ?? m[5] ?? repo,
    number: Number(m[3] ?? m[6]),
  };
}

function toStatus(s: string): FileStatus {
  if (s === "added" || s === "removed" || s === "renamed") return s;
  return "modified";
}

const statusOf = (err: unknown) => (err as { status?: number }).status;

/** Adds a few unchanged rows around a hunk from the file at the PR's head. */
export function addAround(hunk: Hunk, fileText: string, rows = AROUND_ROWS): void {
  const news = hunk.lines.flatMap((l) => (l.newNo === undefined ? [] : [l.newNo]));
  const first = news[0];
  const last = news.at(-1);
  if (first === undefined || last === undefined) return;
  const all = fileText.split(/\r?\n/);
  const before = all.slice(Math.max(0, first - 1 - rows), first - 1);
  const after = all.slice(last, last + rows);
  // The diff was checked for secrets, but these rows were not.
  if (holdsSecret([...before, ...after].join("\n"))) return;
  if (before.length || after.length) hunk.around = { before, after };
}

/** Reads everything the script needs about one pull request. Never checks out any code. */
export async function gatherContext(
  octokit: Octokit,
  owner: string,
  repo: string,
  number: number,
  opts: { ownRunId?: string } = {},
): Promise<PullRequestContext> {
  const notes: string[] = [];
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
  if (rawFiles.length > MAX_FILES)
    notes.push(`The PR changes ${rawFiles.length} files; only the first ${MAX_FILES} were read.`);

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
    const skip =
      skipReason(f.filename, f.previous_filename) ??
      (f.patch && holdsSecret(f.patch) ? "sensitive" : undefined);
    if (skip) change.skipped = skip;
    else if (!f.patch) change.skipped = f.additions + f.deletions > 0 ? "too-large" : "no-patch";
    else {
      const pieces = parsePatch(f.patch).flatMap((p) => splitHunk(p));
      // The start of a deleted file says what it was. The rest only crowds out new code.
      for (const h of f.status === "removed" ? pieces.slice(0, 1) : pieces) {
        const hunk: Hunk = {
          id: `h${++hunkSeq}`,
          file: f.filename,
          header: h.header,
          lines: h.lines,
          additions: h.lines.filter((l) => l.kind === "add").length,
          deletions: h.lines.filter((l) => l.kind === "del").length,
          score: 0,
        };
        hunk.score = scoreHunk(hunk, change, pr.title);
        change.hunks.push(hunk);
      }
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
    changedFiles: pr.changed_files,
    additions: pr.additions,
    deletions: pr.deletions,
    shape: classifyShape(files),
    notes,
  };

  // The rest adds detail. A failure is noted and the video goes ahead without it.
  const loadIssue = async () => {
    const ref = linkedIssue(ctx.body, owner, repo);
    if (!ref) return;
    try {
      const { data } = await octokit.issues.get({
        owner: ref.owner,
        repo: ref.repo,
        issue_number: ref.number,
      });
      ctx.linkedIssue = { number: ref.number, title: data.title, body: data.body ?? "" };
    } catch (err) {
      notes.push(
        `Could not read linked issue ${ref.owner}/${ref.repo}#${ref.number} (HTTP ${statusOf(err)}). Private repos need issues: read.`,
      );
    }
  };

  const loadCi = async () => {
    try {
      const all = await octokit.paginate(octokit.checks.listForRef, {
        owner,
        repo,
        ref: pr.head.sha,
        per_page: 100,
      });
      const own = opts.ownRunId ? `/runs/${opts.ownRunId}/` : undefined;
      const runs = all.filter((c) => !(own && c.details_url?.includes(own)));
      if (runs.length === 0) return;
      const failed = runs.filter((c) => c.conclusion === "failure" || c.conclusion === "timed_out");
      ctx.ci = {
        passed: runs.filter((c) => c.conclusion === "success").length,
        failed: failed.length,
        pending: runs.filter((c) => c.status !== "completed").length,
        failedNames: failed.map((c) => c.name).slice(0, 5),
      };
    } catch (err) {
      notes.push(`Could not read CI status (HTTP ${statusOf(err)}). Add checks: read to show it.`);
    }
  };

  const loadAround = async () => {
    const top = files
      .filter((f) => f.status === "modified" || f.status === "renamed")
      .flatMap((f) => f.hunks)
      .sort((a, b) => b.score - a.score)
      .slice(0, AROUND_HUNKS);
    const paths = [...new Set(top.map((h) => h.file))];
    await Promise.all(
      paths.map(async (path) => {
        try {
          const { data } = await octokit.repos.getContent({ owner, repo, path, ref: pr.head.sha });
          if (Array.isArray(data) || data.type !== "file" || !data.content) return;
          const text = Buffer.from(data.content, "base64").toString("utf8");
          for (const h of top) if (h.file === path) addAround(h, text);
        } catch (err) {
          notes.push(`Could not read ${path} for surrounding code (HTTP ${statusOf(err)}).`);
        }
      }),
    );
  };

  await Promise.all([loadIssue(), loadCi(), loadAround()]);
  return ctx;
}
