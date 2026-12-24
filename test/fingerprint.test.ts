import { describe, expect, it } from "vitest";
import { fingerprint } from "../src/context/fingerprint.ts";
import type { FileChange, PullRequestContext } from "../src/context/types.ts";
import { sampleContext } from "./fixtures/sample.ts";

const print = (ctx: PullRequestContext, settings = "1.0.0|af_heart") => fingerprint(ctx, settings);
const firstFile = (ctx: PullRequestContext) => ctx.files[0] as FileChange;

describe("fingerprint", () => {
  it("is the same for the same PR", () => {
    expect(print(sampleContext())).toBe(print(sampleContext()));
    expect(print(sampleContext())).toMatch(/^[0-9a-f]{32}$/);
  });

  it("ignores what a merge from main or a new CI result changes", () => {
    const ctx = sampleContext();
    const after = {
      ...sampleContext(),
      headSha: "f00d",
      commits: [...ctx.commits, "Merge branch 'main' into login-rate-limit"],
      ci: { passed: 9, failed: 0, pending: 0, failedNames: [] },
    };
    expect(print(after)).toBe(print(ctx));
  });

  it("changes with any line of code, the PR's text, or the settings", () => {
    const base = print(sampleContext());
    const edited = sampleContext();
    const hunk = firstFile(edited).hunks[0];
    hunk?.lines.push({ kind: "add", text: "audit(ip);", newNo: 99 });
    expect(print(edited)).not.toBe(base);
    expect(print({ ...sampleContext(), title: "Something else" })).not.toBe(base);
    expect(print({ ...sampleContext(), body: "New description" })).not.toBe(base);
    expect(print(sampleContext(), "1.0.1|af_heart")).not.toBe(base);
  });
});
