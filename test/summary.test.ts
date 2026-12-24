import { describe, expect, it } from "vitest";
import type { Outcome } from "../src/action/run.ts";
import { jobSummary } from "../src/action/summary.ts";

describe("jobSummary", () => {
  it("says what happened, links the comment and adds up the steps", () => {
    const outcome = {
      status: "done",
      steps: { "Read the pull request": 1.2, Speak: 18.4, Render: 17.1 },
      video: { duration: 58.4, videoBytes: 2_900_000 },
    } as unknown as Outcome;
    const md = jobSummary(outcome, "https://github.com/acme/api/pull/7#issuecomment-1");
    expect(md).toContain("Made a video");
    expect(md).toContain("[Open the comment](https://github.com/acme/api/pull/7#issuecomment-1)");
    expect(md).toContain("Video: 58 s, 2.9 MB");
    expect(md).toContain("| Speak | 18.4 |");
    expect(md).toContain("| **Total** | **36.7** |");
  });

  it("explains a kept video and a failure, without a table when nothing was timed", () => {
    expect(jobSummary({ status: "reused", steps: {} })).toContain("no code changed");
    const failed = jobSummary({ status: "failed", steps: {}, error: "FFmpeg\nstopped" });
    expect(failed).toContain("Error: FFmpeg stopped");
    expect(failed).not.toContain("| Step |");
  });
});
