import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Octokit } from "@octokit/rest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { attach } from "../src/publish/attach.ts";
import {
  type BodyInput,
  clock,
  failedVideoBody,
  safeText,
  textOnlyBody,
  videoBody,
} from "../src/publish/body.ts";
import { publishToRef } from "../src/publish/ref.ts";
import { sampleContext, sampleScript } from "./fixtures/sample.ts";

let dir = "";
let gif = "";
let mp4 = "";
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "diffcast-"));
  gif = join(dir, "diffcast.gif");
  mp4 = join(dir, "diffcast.mp4");
  await writeFile(gif, "gif");
  await writeFile(mp4, "mp4");
});
afterAll(() => rm(dir, { recursive: true, force: true }));

const http = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });

function fakeGit(over: { blob?: () => never; create?: () => void } = {}) {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const log =
    (name: string, sha: string, hook?: () => void) => async (args: Record<string, unknown>) => {
      calls.push([name, args]);
      hook?.();
      return { data: { sha } };
    };
  const git = {
    createBlob: log("blob", "b1", over.blob),
    createTree: log("tree", "t1"),
    createCommit: log("commit", "c0ffee"),
    createRef: log("createRef", "", over.create),
    updateRef: log("updateRef", ""),
  };
  return { octokit: { git } as unknown as Octokit, calls };
}

describe("publishToRef", () => {
  it("stores the files outside branches and links them by commit", async () => {
    const { octokit, calls } = fakeGit();
    const urls = await publishToRef(octokit, { owner: "acme", repo: "api" }, 42, [gif, mp4]);
    expect(urls).toEqual([
      "https://github.com/acme/api/raw/c0ffee/diffcast.gif",
      "https://github.com/acme/api/raw/c0ffee/diffcast.mp4",
    ]);
    const ref = calls.find(([n]) => n === "createRef")?.[1].ref;
    expect(ref).toBe("refs/diffcast/pr-42");
    expect(calls.find(([n]) => n === "commit")?.[1].parents).toEqual([]);
  });

  it("replaces the ref on the next push", async () => {
    const { octokit, calls } = fakeGit({
      create: () => {
        throw http(422);
      },
    });
    await publishToRef(octokit, { owner: "acme", repo: "api" }, 42, [gif]);
    expect(calls.at(-1)).toMatchObject(["updateRef", { ref: "diffcast/pr-42", force: true }]);
  });

  it("says which permission is missing", async () => {
    const { octokit } = fakeGit({
      blob: () => {
        throw http(403);
      },
    });
    const run = publishToRef(octokit, { owner: "acme", repo: "api" }, 42, [gif]);
    await expect(run).rejects.toThrow(/contents: write/);
  });
});

describe("attach", () => {
  it("uploads and returns the link, and explains a refused token", async () => {
    const seen: string[] = [];
    let status = 201;
    vi.stubGlobal("fetch", async (url: URL) => {
      seen.push(String(url));
      return new Response(JSON.stringify({ url: "https://github.com/user-attachments/assets/1" }), {
        status,
      });
    });
    expect(await attach(mp4, "tok", 7)).toContain("user-attachments");
    expect(seen[0]).toContain("content_type=video%2Fmp4&repository_id=7");
    expect(seen[0]).not.toContain("tok");
    status = 404;
    await expect(attach(mp4, "tok", 7)).rejects.toThrow(/upload-token must be/);
    vi.unstubAllGlobals();
  });
});

const input = (over: Partial<BodyInput> = {}): BodyInput => ({
  ctx: sampleContext(),
  script: sampleScript(),
  chapters: sampleScript().scenes.map((s, i) => ({
    title: s.title,
    subtitle: s.subtitle,
    start: i * 8,
  })),
  duration: 62.4,
  videoBytes: 2_460_000,
  media: { gif: "https://x/g.gif", video: "https://x/v.mp4", run: "https://x/runs/1" },
  model: "claude-opus-5-5",
  version: "0.1.0",
  command: "/diffcast",
  notes: [],
  ...over,
});

describe("videoBody", () => {
  it("shows the GIF, the video link, the summary and chapters", () => {
    const body = videoBody(input());
    expect(body).toContain(
      "[![Preview of the video walkthrough of #42](https://x/g.gif)](https://x/v.mp4)",
    );
    expect(body).toContain("**[Open the video](https://x/v.mp4)** (1:02, 2.5 MB MP4)");
    expect(body).toContain("- `0:16` **A sliding window** kept in memory");
    expect(body).toContain("for `0123456`");
  });

  it("uses the inline player when there is one, alone in its paragraph", () => {
    const player = "https://github.com/user-attachments/assets/1";
    const body = videoBody(input({ media: { player, gif: "https://x/g.gif" } }));
    expect(body.startsWith(`${player}\n\n`)).toBe(true);
    expect(body).not.toContain("g.gif");
  });

  it("points to the workflow run when only the artifact was stored", () => {
    const body = videoBody(input({ media: { run: "https://x/runs/1" } }));
    expect(body).toContain("https://x/runs/1#artifacts");
    expect(body).not.toContain("![");
  });
});

describe("safeText", () => {
  it("cannot ping people, link issues, or add HTML or links", () => {
    const s = safeText("Thanks @sam, see #12 <img src=x> [x](http://evil) **bold**");
    expect(s).not.toMatch(/@sam|#12|<img|\[x\]\(|\*\*bold/);
  });
  it("leaves code names exactly as they are", () => {
    expect(safeText("`a_b` and `@types/node`")).toBe("`a_b` and `@types/node`");
  });
});

describe("textOnlyBody", () => {
  it("explains PRs without a video and lists their files", () => {
    const docs = textOnlyBody(sampleContext({ shape: "docs-only" }));
    expect(docs).toContain("only changes documentation");
    expect(docs).toContain("`pnpm-lock.yaml` +212 −40");
    expect(textOnlyBody(sampleContext({ shape: "normal" }))).toBeUndefined();
    expect(textOnlyBody(sampleContext({ shape: "huge" }))).toBeUndefined();
  });
});

describe("failedVideoBody", () => {
  it("gives the walkthrough as text with the error and the log", () => {
    const body = failedVideoBody(sampleScript(), "FFmpeg stopped (exit 1)", "https://x/runs/1");
    expect(body).toContain("FFmpeg stopped (exit 1) ([log](https://x/runs/1))");
    expect(body).toContain("The login route asks the limiter");
    expect(body).toContain("- `x-forwarded-for` can be faked");
  });
});

describe("clock", () => {
  it("formats seconds", () => {
    expect([0, 9.9, 60, 125].map(clock)).toEqual(["0:00", "0:09", "1:00", "2:05"]);
  });
});
