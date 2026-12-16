import type { Octokit } from "@octokit/rest";
import { describe, expect, it } from "vitest";
import { existingContent, MARKER, renderComment, StatusComment } from "../src/action/comment.ts";

/** A tiny in-memory stand-in for the comment API. */
function fakeOctokit(initial: string[] = []) {
  const comments = initial.map((body, i) => ({ id: i + 1, body, html_url: `https://x/${i + 1}` }));
  const issues = {
    listComments: () => {},
    createComment: async ({ body }: { body: string }) => {
      const c = { id: comments.length + 1, body, html_url: `https://x/${comments.length + 1}` };
      comments.push(c);
      return { data: c };
    },
    updateComment: async ({ comment_id, body }: { comment_id: number; body: string }) => {
      const c = comments.find((x) => x.id === comment_id);
      if (!c) throw new Error("no such comment");
      c.body = body;
      return { data: c };
    },
  };
  const paginate = {
    iterator: async function* () {
      yield { data: comments };
    },
  };
  return { octokit: { issues, paginate } as unknown as Octokit, comments };
}

describe("StatusComment", () => {
  it("creates one comment, then edits it", async () => {
    const { octokit, comments } = fakeOctokit(["LGTM"]);
    const c = new StatusComment(octokit, "o", "r", 1);
    await c.load();
    await c.status("Working");
    await c.publish("the video");
    expect(comments).toHaveLength(2);
    expect(comments[1]?.body).toContain("the video");
    expect(comments[1]?.body).not.toContain("Working");
  });

  it("finds its comment on the next run and keeps the old video while working", async () => {
    const { octokit, comments } = fakeOctokit([
      renderComment({ status: "", content: "old video" }),
    ]);
    const c = new StatusComment(octokit, "o", "r", 1);
    await c.load();
    await c.status("Updating for abc1234");
    expect(comments).toHaveLength(1);
    expect(comments[0]?.body).toContain("Updating for abc1234");
    expect(comments[0]?.body).toContain("old video");
    await c.publish("new video");
    expect(comments[0]?.body).toContain("new video");
    expect(comments[0]?.body).not.toContain("old video");
  });
});

describe("existingContent", () => {
  it("returns nothing for a comment without content", () => {
    expect(existingContent(`${MARKER}\nWorking`)).toBe("");
    expect(existingContent("")).toBe("");
  });
});
