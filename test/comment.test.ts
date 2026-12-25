import { Octokit } from "@octokit/rest";
import { describe, expect, it } from "vitest";
import {
  existingContent,
  isOurs,
  MARKER,
  redact,
  renderComment,
  StatusComment,
  tokenLogin,
} from "../src/action/comment.ts";

const BOT = { login: "github-actions[bot]", type: "Bot" };
type User = { login: string; type: string };

/** A tiny in-memory stand-in for the comment API. Strings are comments by the Actions bot. */
function fakeOctokit(initial: Array<string | { body: string; user: User }> = [], self?: string) {
  const comments = initial.map((c, i) => ({
    id: i + 1,
    html_url: `https://x/${i + 1}`,
    ...(typeof c === "string" ? { body: c, user: BOT } : c),
  }));
  let nextId = comments.length + 1;
  const issues = {
    listComments: () => {},
    createComment: async ({ body }: { body: string }) => {
      const user = self ? { login: self, type: "User" } : BOT;
      const c = { id: nextId, body, html_url: `https://x/${nextId++}`, user };
      comments.push(c);
      return { data: c };
    },
    updateComment: async ({ comment_id, body }: { comment_id: number; body: string }) => {
      const c = comments.find((x) => x.id === comment_id);
      if (!c) throw Object.assign(new Error("Not Found"), { status: 404 });
      c.body = body;
      return { data: c };
    },
  };
  const users = {
    getAuthenticated: async () => {
      if (!self) throw Object.assign(new Error("Resource not accessible"), { status: 403 });
      return { data: { login: self } };
    },
  };
  const paginate = {
    iterator: async function* () {
      yield { data: comments };
    },
  };
  return { octokit: { issues, users, paginate } as unknown as Octokit, comments };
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

describe("StatusComment safety", () => {
  it("ignores a stranger's comment that copies the marker", async () => {
    const stranger = { login: "mallory", type: "User" };
    const { octokit, comments } = fakeOctokit([
      { body: `Thanks! ${MARKER}`, user: stranger },
      { body: renderComment({ status: "", content: "planted" }), user: stranger },
    ]);
    const c = new StatusComment(octokit, "o", "r", 1);
    await c.load();
    await c.publish("the video");
    expect(comments).toHaveLength(3);
    expect(comments[0]?.body).toBe(`Thanks! ${MARKER}`);
    expect(comments[2]?.body).toContain("the video");
    expect(comments[2]?.body).not.toContain("planted");
  });

  it("finds its own comment when the token is a person's", async () => {
    const me = { login: "ezra", type: "User" };
    const { octokit, comments } = fakeOctokit(
      [{ body: renderComment({ status: "", content: "old" }), user: me }],
      "ezra",
    );
    const c = new StatusComment(octokit, "o", "r", 1);
    await c.load();
    await c.publish("new");
    expect(comments).toHaveLength(1);
    expect(comments[0]?.body).toContain("new");
  });

  it("starts a new comment when someone deleted it during the run", async () => {
    const { octokit, comments } = fakeOctokit([renderComment({ status: "", content: "v1" })]);
    const c = new StatusComment(octokit, "o", "r", 1);
    await c.load();
    comments.length = 0;
    await c.status("Working");
    await c.publish("v2");
    expect(comments).toHaveLength(1);
    expect(comments[0]?.body).toContain("v2");
  });

  it("says whether it has read the PR's comments", async () => {
    const c = new StatusComment(fakeOctokit().octokit, "o", "r", 1);
    expect(c.loaded).toBe(false);
    await c.load();
    expect(c.loaded).toBe(true);
  });

  it("never posts a secret, even split over lines and escaped", async () => {
    const key = "sk-ant-api03_SECRET\nPART_TWO_123";
    const { octokit, comments } = fakeOctokit();
    const c = new StatusComment(octokit, "o", "r", 1, [key]);
    await c.load();
    await c.status(`Headers.append: "${key.replace("\n", " ").replace(/_/g, "\\_")}" is invalid`);
    expect(comments[0]?.body).not.toMatch(/SECRET|PART/);
    expect(comments[0]?.body).toContain("[secret removed]");
  });
});

describe("isOurs and redact", () => {
  it("needs the marker first, and a bot or the token's own user", () => {
    const body = `${MARKER}\nhi`;
    expect(isOurs({ body, user: BOT })).toBe(true);
    expect(isOurs({ body: `x ${body}`, user: BOT })).toBe(false);
    expect(isOurs({ body, user: { login: "sam", type: "User" } })).toBe(false);
    expect(isOurs({ body, user: { login: "sam", type: "User" } }, "sam")).toBe(true);
  });

  it("leaves text without secrets alone, and ignores short ones", () => {
    expect(redact("all fine", ["sk-123456789"])).toBe("all fine");
    expect(redact("a b", ["a"])).toBe("a b");
  });
});

describe("existingContent", () => {
  it("returns nothing for a comment without content", () => {
    expect(existingContent(`${MARKER}\nWorking`)).toBe("");
    expect(existingContent("")).toBe("");
  });
});

describe("tokenLogin", () => {
  it("does not ask GitHub who an Actions token is, since it is no user", async () => {
    const asked: string[] = [];
    const login = async (token: string) => {
      const octokit = new Octokit({
        auth: token,
        log: { debug() {}, info() {}, warn() {}, error() {} },
      });
      octokit.hook.wrap("request", async (_req, options) => {
        asked.push(String(options.url));
        return { data: { login: "sam" }, status: 200, headers: {}, url: "" } as never;
      });
      return tokenLogin(octokit);
    };
    expect(await login("ghs_installationtoken")).toBeUndefined();
    // The Actions token's shape on 2026-12-25: ghs_ and two dots, which Octokit calls "app".
    expect(await login("ghs_aaaa.bbbb.cccc")).toBeUndefined();
    expect(asked).toEqual([]);
    expect(await login("ghp_personaltoken")).toBe("sam");
    expect(asked).toEqual(["/user"]);
  });
});
