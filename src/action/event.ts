/** What a workflow event asks Diffcast to do. */
export type Trigger =
  | {
      kind: "run";
      pr: number;
      reason: string;
      /** Set for comment commands: the caller must confirm this user has write access. */
      requestedBy?: string;
      /** Someone asked for this video: make a new one even if the code is unchanged. */
      fresh?: boolean;
    }
  | { kind: "skip"; reason: string; pr?: number; explain?: string }
  /**
   * Load the voice model so the action can save it to the cache. Runs from comments get
   * read-only caches since June 2026, so a schedule or a manual run has to do it.
   */
  | { kind: "warm"; reason: string };

export interface TriggerOptions {
  label: string;
  command: string;
  requireLabel: boolean;
}

interface PullPayload {
  action?: string;
  label?: { name?: string };
  pull_request?: {
    number: number;
    draft?: boolean;
    state?: string;
    labels?: Array<{ name?: string }>;
    head?: { repo?: { full_name?: string } | null };
    base?: { repo?: { full_name?: string } };
  };
}

interface CommentPayload {
  action?: string;
  issue?: { number: number; pull_request?: unknown; state?: string };
  comment?: {
    body?: string;
    author_association?: string;
    user?: { login?: string; type?: string };
  };
}

/** First filter only. Members and collaborators can be read-only, so access is checked again. */
const INSIDERS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

export const FORK_EXPLAIN =
  "This pull request comes from a fork, so GitHub does not give this workflow your secrets or a token that can comment. A maintainer can comment `/diffcast` on the PR to make the video: comment-triggered runs read the diff through the API and never run the fork's code.";

export const TARGET_EXPLAIN =
  "Diffcast does not run on `pull_request_target`. That event gives secrets to workflows started by forks, which is dangerous when anything from the fork is checked out or run. Use `pull_request` plus `issue_comment` instead (see the README).";

/** Decides whether this event should make a video, and for which PR. */
export function resolveTrigger(eventName: string, payload: unknown, opts: TriggerOptions): Trigger {
  if (eventName === "pull_request_target")
    return { kind: "skip", reason: "pull_request_target", explain: TARGET_EXPLAIN };

  if (eventName === "pull_request") {
    const p = payload as PullPayload;
    const pr = p.pull_request;
    if (!pr) return { kind: "skip", reason: "no pull request in the event" };
    if (p.action === "closed" || pr.state === "closed")
      return { kind: "skip", reason: "the PR is closed", pr: pr.number };
    const fork = (pr.head?.repo?.full_name ?? "") !== (pr.base?.repo?.full_name ?? "");
    if (fork)
      return {
        kind: "skip",
        reason: "the PR comes from a fork",
        pr: pr.number,
        explain: FORK_EXPLAIN,
      };
    const hasLabel = (pr.labels ?? []).some((l) => l.name === opts.label);
    if (p.action === "labeled") {
      return p.label?.name === opts.label
        ? { kind: "run", pr: pr.number, reason: `labeled ${opts.label}` }
        : {
            kind: "skip",
            reason: `labeled ${p.label?.name ?? "something else"}, not ${opts.label}`,
            pr: pr.number,
          };
    }
    if (!["opened", "synchronize", "reopened", "ready_for_review"].includes(p.action ?? "")) {
      return {
        kind: "skip",
        reason: `pull_request ${p.action ?? "event"} is not handled`,
        pr: pr.number,
      };
    }
    if (opts.requireLabel && !hasLabel)
      return { kind: "skip", reason: `the PR has no ${opts.label} label`, pr: pr.number };
    if (pr.draft && !hasLabel) return { kind: "skip", reason: "the PR is a draft", pr: pr.number };
    return { kind: "run", pr: pr.number, reason: `pull_request ${p.action}` };
  }

  if (eventName === "issue_comment") {
    const p = payload as CommentPayload;
    if (p.action !== "created")
      return { kind: "skip", reason: `comment ${p.action ?? "event"} is not handled` };
    if (!p.issue?.pull_request)
      return { kind: "skip", reason: "the comment is not on a pull request" };
    const first = (p.comment?.body ?? "").trim().split(/\s+/)[0] ?? "";
    if (first !== opts.command)
      return {
        kind: "skip",
        reason: `the comment does not start with ${opts.command}`,
        pr: p.issue.number,
      };
    if (p.comment?.user?.type === "Bot")
      return { kind: "skip", reason: "the comment is from a bot", pr: p.issue.number };
    if (!INSIDERS.has(p.comment?.author_association ?? ""))
      return {
        kind: "skip",
        reason: `${p.comment?.user?.login ?? "the commenter"} does not have write access`,
        pr: p.issue.number,
      };
    if (p.issue.state === "closed")
      return { kind: "skip", reason: "the PR is closed", pr: p.issue.number };
    const login = p.comment?.user?.login;
    if (!login) return { kind: "skip", reason: "the comment has no author", pr: p.issue.number };
    return {
      kind: "run",
      pr: p.issue.number,
      reason: `${opts.command} from ${login}`,
      requestedBy: login,
      fresh: true,
    };
  }

  if (eventName === "workflow_dispatch") {
    const raw = ((payload as { inputs?: Record<string, string> }).inputs?.pr ?? "").trim();
    if (!raw) return { kind: "warm", reason: "manual run without a PR: caching the voice model" };
    const n = Number(raw);
    return Number.isInteger(n) && n > 0
      ? { kind: "run", pr: n, reason: "manual run", fresh: true }
      : { kind: "skip", reason: `the \`pr\` input "${raw}" is not a PR number` };
  }

  if (eventName === "schedule")
    return { kind: "warm", reason: "scheduled run: keeping the voice model cached" };

  return { kind: "skip", reason: `${eventName} events are not handled` };
}
