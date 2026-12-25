import { describe, expect, it } from "vitest";
import { resolveTrigger } from "../src/action/event.ts";

const opts = { label: "diffcast", command: "/diffcast", requireLabel: true };

function pull(
  action: string,
  over: Record<string, unknown> = {},
  extra: Record<string, unknown> = {},
) {
  return {
    action,
    pull_request: {
      number: 7,
      state: "open",
      draft: false,
      labels: [],
      head: { repo: { full_name: "acme/api" } },
      base: { repo: { full_name: "acme/api" } },
      ...over,
    },
    ...extra,
  };
}

function comment(
  body: string,
  over: Record<string, unknown> = {},
  issue: Record<string, unknown> = {},
) {
  return {
    action: "created",
    issue: { number: 7, state: "open", pull_request: {}, ...issue },
    comment: { body, author_association: "MEMBER", user: { login: "sam", type: "User" }, ...over },
  };
}

const labels = [{ name: "diffcast" }];

describe("pull_request", () => {
  it("runs when a labelled PR is opened, pushed to, reopened or marked ready", () => {
    for (const action of ["opened", "synchronize", "reopened", "ready_for_review"]) {
      expect(resolveTrigger("pull_request", pull(action, { labels }), opts)).toMatchObject({
        kind: "run",
        pr: 7,
      });
    }
  });

  it("skips PRs without the label, unless the label is not required", () => {
    expect(resolveTrigger("pull_request", pull("opened"), opts).kind).toBe("skip");
    expect(
      resolveTrigger("pull_request", pull("opened"), { ...opts, requireLabel: false }).kind,
    ).toBe("run");
  });

  it("runs when the diffcast label is added, and ignores other labels", () => {
    const added = pull("labeled", { labels }, { label: { name: "diffcast" } });
    expect(resolveTrigger("pull_request", added, opts).kind).toBe("run");
    // The PR already has the label, but this event is about another one: don't render again.
    const other = pull("labeled", { labels }, { label: { name: "bug" } });
    expect(resolveTrigger("pull_request", other, opts).kind).toBe("skip");
  });

  it("skips forks with an explanation, even when labelled", () => {
    const fork = pull("opened", { labels, head: { repo: { full_name: "stranger/api" } } });
    const t = resolveTrigger("pull_request", fork, opts);
    expect(t).toMatchObject({ kind: "skip", reason: "the PR comes from a fork" });
    expect(t.kind === "skip" && t.explain).toContain("/diffcast");
  });

  it("treats a deleted head repo as a fork", () => {
    const gone = pull("opened", { labels, head: { repo: null } });
    expect(resolveTrigger("pull_request", gone, opts).reason).toBe("the PR comes from a fork");
  });

  it("skips closed PRs, and drafts that did not opt in", () => {
    expect(resolveTrigger("pull_request", pull("closed", { labels }), opts).kind).toBe("skip");
    const open = { ...opts, requireLabel: false };
    expect(resolveTrigger("pull_request", pull("opened", { draft: true }), open).kind).toBe("skip");
    expect(resolveTrigger("pull_request", pull("opened", { draft: true, labels }), open).kind).toBe(
      "run",
    );
  });
});

describe("fresh videos", () => {
  it("are made when someone asks, and not on an ordinary push", () => {
    expect(resolveTrigger("issue_comment", comment("/diffcast"), opts)).toMatchObject({
      fresh: true,
    });
    const manual = resolveTrigger("workflow_dispatch", { inputs: { pr: "7" } }, opts);
    expect(manual).toMatchObject({ kind: "run", fresh: true });
    const labels = [{ name: "diffcast" }];
    const push = resolveTrigger("pull_request", pull("synchronize", { labels }), opts);
    expect(push.kind === "run" && push.fresh).toBeFalsy();
  });
});

describe("pull_request_target", () => {
  it("always refuses and says why", () => {
    const t = resolveTrigger("pull_request_target", pull("opened", { labels }), opts);
    expect(t.kind).toBe("skip");
    expect(t.kind === "skip" && t.explain).toContain("dangerous");
  });
});

describe("issue_comment", () => {
  it("runs on the command and reports who asked, so access can be checked", () => {
    expect(resolveTrigger("issue_comment", comment("/diffcast"), opts)).toMatchObject({
      kind: "run",
      pr: 7,
      requestedBy: "sam",
    });
    expect(resolveTrigger("issue_comment", comment("  /diffcast please\n"), opts).kind).toBe("run");
  });

  it("ignores other comments, lookalike commands and quotes", () => {
    for (const body of ["LGTM", "/diffcasting", "try /diffcast", "> /diffcast", ""]) {
      expect(resolveTrigger("issue_comment", comment(body), opts).kind).toBe("skip");
    }
  });

  it("ignores outsiders, bots, plain issues, closed PRs and edits", () => {
    const outsider = comment("/diffcast", { author_association: "CONTRIBUTOR" });
    expect(resolveTrigger("issue_comment", outsider, opts).kind).toBe("skip");
    const bot = comment("/diffcast", { user: { login: "x[bot]", type: "Bot" } });
    expect(resolveTrigger("issue_comment", bot, opts).kind).toBe("skip");
    const issue = comment("/diffcast", {}, { pull_request: undefined });
    expect(resolveTrigger("issue_comment", issue, opts).kind).toBe("skip");
    const closed = comment("/diffcast", {}, { state: "closed" });
    expect(resolveTrigger("issue_comment", closed, opts).kind).toBe("skip");
    const edited = { ...comment("/diffcast"), action: "edited" };
    expect(resolveTrigger("issue_comment", edited, opts).kind).toBe("skip");
  });
});

describe("other events", () => {
  it("runs workflow_dispatch with a valid PR number only", () => {
    expect(resolveTrigger("workflow_dispatch", { inputs: { pr: "12" } }, opts)).toMatchObject({
      kind: "run",
      pr: 12,
    });
    for (const pr of ["abc", "-1", "1.5"]) {
      expect(resolveTrigger("workflow_dispatch", { inputs: { pr } }, opts).kind).toBe("skip");
    }
  });

  it("caches the voice model on a schedule, or a manual run without a PR", () => {
    // Comment runs get read-only caches since June 2026, so these keep the model cached.
    expect(resolveTrigger("schedule", {}, opts).kind).toBe("warm");
    expect(resolveTrigger("workflow_dispatch", {}, opts).kind).toBe("warm");
    expect(resolveTrigger("workflow_dispatch", { inputs: { pr: " " } }, opts).kind).toBe("warm");
  });

  it("skips anything else", () => {
    expect(resolveTrigger("push", {}, opts)).toMatchObject({ kind: "skip" });
  });
});
