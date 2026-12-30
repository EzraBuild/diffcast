import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Octokit } from "@octokit/rest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { StatusComment } from "../src/action/comment.ts";
import { readInputs } from "../src/action/inputs.ts";
import { type RunInput, run } from "../src/action/run.ts";
import type { VideoResult } from "../src/pipeline.ts";
import type { ScriptModel } from "../src/script/models/types.ts";
import { sampleScript } from "./fixtures/sample.ts";

let dir = "";
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "diffcast-"));
  await writeFile(join(dir, "v.mp4"), "mp4");
  await writeFile(join(dir, "v.gif"), "gif");
  await writeFile(join(dir, "script.json"), JSON.stringify(sampleScript()));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

const video = (over: Partial<VideoResult> = {}): VideoResult => ({
  videoPath: join(dir, "v.mp4"),
  gifPath: join(dir, "v.gif"),
  videoBytes: 2_500_000,
  gifBytes: 600_000,
  duration: 58,
  chapters: [{ title: "Rate limiting on login", subtitle: "", start: 0 }],
  timings: {},
  ...over,
});

const CODE = [
  {
    filename: "src/login.ts",
    status: "modified",
    additions: 2,
    deletions: 1,
    patch: "@@ -1,2 +1,3 @@\n a\n-old\n+checkLogin(ip);\n+return deny(429);",
  },
];
const DOCS = [
  {
    filename: "README.md",
    status: "modified",
    additions: 1,
    deletions: 0,
    patch: "@@ -1 +1 @@\n+hi",
  },
];

function setup(
  over: { files?: unknown[]; writeDenied?: boolean; env?: Record<string, string> } = {},
) {
  const comments: Array<{ id: number; body: string; html_url: string }> = [];
  const bodies: string[] = [];
  const save = (body: string) => {
    bodies.push(body);
    const c = comments[0] ?? {
      id: 1,
      body,
      html_url: "https://x/c/1",
      user: { login: "github-actions[bot]", type: "Bot" },
    };
    c.body = body;
    comments[0] = c;
    return { data: c };
  };
  const sha = async () => {
    if (over.writeDenied) throw Object.assign(new Error("no"), { status: 403 });
    return { data: { sha: "c0ffee" } };
  };
  const paginate = Object.assign(
    async (name: string) =>
      name === "files"
        ? (over.files ?? CODE)
        : name === "commits"
          ? [{ commit: { message: "x" } }]
          : [],
    {
      async *iterator() {
        yield { data: comments };
      },
    },
  );
  const octokit = {
    paginate,
    pulls: {
      listFiles: "files",
      listCommits: "commits",
      get: async () => ({
        data: {
          title: "Limit logins",
          body: "",
          user: { login: "sam" },
          base: { ref: "main", repo: { full_name: "acme/api", private: true } },
          head: { ref: "limit", sha: "0123456789", repo: { full_name: "acme/api" } },
          additions: 2,
          deletions: 1,
        },
      }),
    },
    checks: { listForRef: "checks" },
    repos: {
      get: async () => ({ data: { id: 7 } }),
      getContent: async () => ({ data: { type: "file", content: "" } }),
    },
    issues: {
      listComments: "comments",
      createComment: async ({ body }: { body: string }) => save(body),
      updateComment: async ({ body }: { body: string }) => save(body),
    },
    git: { createBlob: sha, createTree: sha, createCommit: sha, createRef: sha, updateRef: sha },
  } as unknown as Octokit;
  const warnings: string[] = [];
  const base: RunInput = {
    octokit,
    owner: "acme",
    repo: "api",
    pr: 42,
    inputs: readInputs({
      DIFFCAST_GITHUB_TOKEN: "t",
      DIFFCAST_SCRIPT_FILE: join(dir, "script.json"),
      ...over.env,
    }),
    comment: new StatusComment(octokit, "acme", "api", 42),
    model: undefined,
    outDir: dir,
    runUrl: "https://x/runs/1",
    log: () => {},
    warn: (w) => warnings.push(w),
    render: async () => video(),
    voices: [],
  };
  return { base, bodies, warnings, last: () => bodies.at(-1) ?? "" };
}

describe("run", () => {
  it("times each step for the job summary", async () => {
    const t = setup();
    const outcome = await run(t.base);
    expect(Object.keys(outcome.steps)).toEqual(
      expect.arrayContaining([
        "Read the pull request",
        "Write and check the script",
        "Store the video",
        "Post the comment",
      ]),
    );
    for (const seconds of Object.values(outcome.steps)) expect(seconds).toBeGreaterThanOrEqual(0);
  });

  it("posts progress, then the video, in one comment", async () => {
    const t = setup();
    expect(await run(t.base)).toMatchObject({ status: "done" });
    expect(t.bodies.length).toBeGreaterThan(2);
    expect(t.bodies[0]).toContain("Reading the pull request");
    expect(t.last()).toContain("/raw/c0ffee/v.gif");
    expect(t.last()).toContain("/raw/c0ffee/v.mp4");
    expect(t.last()).not.toContain("takes a minute");
  });

  it("warns when a prepared script makes claims this PR does not support", async () => {
    const t = setup();
    await run(t.base);
    expect(t.warnings.join()).toContain("does not match this PR");
  });

  it("answers docs-only PRs in text without calling a model or rendering", async () => {
    const t = setup({ files: DOCS });
    const render = vi.fn();
    expect(await run({ ...t.base, render })).toMatchObject({ status: "text-only" });
    expect(render).not.toHaveBeenCalled();
    expect(t.last()).toContain("only changes documentation");
  });

  it("links the workflow run when storage is artifact", async () => {
    const t = setup({ env: { DIFFCAST_STORAGE: "artifact" } });
    await run(t.base);
    expect(t.last()).toContain("https://x/runs/1#artifacts");
    expect(t.last()).not.toContain("c0ffee");
  });

  it("still delivers the video when it may not write the preview", async () => {
    const t = setup({ writeDenied: true });
    expect((await run(t.base)).status).toBe("done");
    expect(t.last()).toContain("https://x/runs/1#artifacts");
    expect(t.last()).toContain("the job needs `contents: write`");
    expect(t.warnings.join()).toContain("contents: write");
  });

  it("falls back to the hidden ref when the upload token is refused", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 404 }));
    const t = setup({ env: { DIFFCAST_UPLOAD_TOKEN: "bad" } });
    await run(t.base);
    vi.unstubAllGlobals();
    expect(t.last()).toContain("/raw/c0ffee/v.gif");
    expect(t.warnings.join()).toContain("No inline player");
  });

  it("does not send the upload token anywhere on GitHub Enterprise", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    vi.stubEnv("GITHUB_SERVER_URL", "https://git.example.com");
    try {
      const t = setup({ env: { DIFFCAST_UPLOAD_TOKEN: "gho_abc" } });
      expect(await run(t.base)).toMatchObject({ status: "done" });
      expect(fetch).not.toHaveBeenCalled();
      expect(t.last()).toContain("the inline player only works on github.com");
      expect(t.last()).toContain("Open the video");
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  });

  it("posts the walkthrough as text when rendering fails", async () => {
    const t = setup();
    const render = async () => {
      throw new Error("FFmpeg stopped (exit 1)");
    };
    const out = await run({ ...t.base, render });
    expect(out).toMatchObject({ status: "failed", error: "FFmpeg stopped (exit 1)" });
    expect(t.last()).toContain("as text instead");
    expect(t.last()).toContain("The login route asks the limiter");
  });

  it("passes preview screenshots to the video, and can be turned off", async () => {
    const shots = { route: "/", after: Buffer.from("png") };
    const seen: unknown[] = [];
    const render: RunInput["render"] = async (i) => {
      seen.push(i.preview);
      return video();
    };
    const capture = vi.fn(async () => shots);
    await run({ ...setup().base, render, capture });
    await run({ ...setup({ env: { DIFFCAST_PREVIEW: "false" } }).base, render, capture });
    expect(seen).toEqual([shots, undefined]);
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it("says so when the video has no voice", async () => {
    const t = setup();
    await run({ ...t.base, render: async () => video({ silent: "download failed" }) });
    expect(t.last()).toContain("captions only");
  });

  it("says which model it switched to, without claiming a failed one wrote the script", async () => {
    const t = setup({ env: { DIFFCAST_SCRIPT_FILE: "" } });
    const logs: string[] = [];
    const model: ScriptModel = {
      name: "gemini-3.5-flash-lite",
      switched: "gemini-3.8-flash was overloaded (HTTP 503)",
      retried: ["gemini-3.5-flash-lite was overloaded (HTTP 503), so it was asked again after 5 s"],
      generate: async () => ({
        object: sampleScript(),
        usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 },
      }),
    };
    // The sample script does not fit this PR, so the run ends with a ScriptError.
    await run({ ...t.base, model, log: (l) => logs.push(l), render: async () => video() }).catch(
      () => {},
    );
    expect(logs).toContain(
      "gemini-3.5-flash-lite was overloaded (HTTP 503), so it was asked again after 5 s.",
    );
    const warned = t.warnings.join("\n");
    expect(warned).toContain(
      "Switched to gemini-3.5-flash-lite because gemini-3.8-flash was overloaded (HTTP 503).",
    );
    expect(warned).not.toContain("wrote the script");
  });

  it("says when some characters may show as boxes", async () => {
    const t = setup();
    await run({ ...t.base, render: async () => video({ fontProblem: "HTTP 404" }) });
    expect(t.last()).toContain("some Chinese, Japanese or Korean characters may show as boxes");
    expect(t.warnings.join()).toContain("HTTP 404");
  });

  it("says why the paid voice was not used", async () => {
    const t = setup();
    await run({ ...t.base, render: async () => video({ voiceChanged: "the key was rejected" }) });
    expect(t.last()).toContain("read by the free voice, because the key was rejected");
  });

  it("captures the preview while the script is being written", async () => {
    const t = setup({ env: { DIFFCAST_SCRIPT_FILE: "" } });
    const events: string[] = [];
    let finish: () => void = () => {};
    const model: ScriptModel = {
      name: "m",
      generate: async () => {
        // Only the first draft waits; repair turns (if any) answer at once.
        if (!events.includes("script done")) {
          events.push("script started");
          await new Promise<void>((ok) => {
            finish = ok;
          });
          events.push("script done");
        }
        return {
          object: sampleScript(),
          usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 },
        };
      },
    };
    const capture: RunInput["capture"] = async () => {
      events.push("preview started");
      setTimeout(() => finish(), 10);
      return undefined;
    };
    // The sample script does not fit this PR, so the run ends with a ScriptError. Only the
    // order of events matters here.
    await run({ ...t.base, model, capture }).catch(() => {});
    expect(events).toContain("script done");
    expect(events.indexOf("preview started")).toBeLessThan(events.indexOf("script done"));
  });

  it("speaks finished sentences while the script is written, with the free voice only", async () => {
    for (const paid of [false, true]) {
      const t = setup({ env: { DIFFCAST_SCRIPT_FILE: "" } });
      const said: string[] = [];
      const speaker = {
        speak: async (text: string) => {
          said.push(text);
          return { samples: new Float32Array(10), sampleRate: 1000 };
        },
      };
      const voice = Object.assign(async () => speaker, paid ? { paid: true } : {});
      let duringScript = -1;
      const model: ScriptModel = {
        name: "m",
        generate: async (_req, onPartial) => {
          onPartial?.(sampleScript());
          await new Promise((ok) => setTimeout(ok, 20));
          duringScript = said.length;
          return {
            object: sampleScript(),
            usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 },
          };
        },
      };
      // The sample script does not fit this PR, so the run ends with a ScriptError.
      await run({ ...t.base, model, voices: [voice] }).catch(() => {});
      expect(duringScript, paid ? "paid voice" : "free voice").toBe(paid ? 0 : said.length);
      expect(said.length > 0).toBe(!paid);
    }
  });

  it("stops the preview when the script fails", async () => {
    const t = setup({ env: { DIFFCAST_SCRIPT_FILE: "" } });
    let signal: AbortSignal | undefined;
    const capture: RunInput["capture"] = async (_o, _c, _l, _d, stop) => {
      signal = stop;
      await new Promise((ok) => stop?.addEventListener("abort", ok));
      return undefined;
    };
    const model: ScriptModel = {
      name: "m",
      generate: async () => {
        throw new Error("Anthropic rejected the API key (HTTP 401). Check the secret.");
      },
    };
    await expect(run({ ...t.base, model, capture })).rejects.toThrow(/rejected the API key/);
    expect(signal?.aborted).toBe(true);
  });

  it("keeps the video when a push changes none of the code, unless asked", async () => {
    const t = setup();
    await run(t.base);
    expect(t.last()).toMatch(/<!-- diffcast:fingerprint=[0-9a-f]+ -->/);
    const render = vi.fn(async () => video());
    const next = async (fresh?: boolean) => {
      const comment = new StatusComment(t.base.octokit, "acme", "api", 42);
      await comment.load();
      return run({ ...t.base, comment, render, fresh });
    };
    expect(await next()).toMatchObject({ status: "reused" });
    expect(render).not.toHaveBeenCalled();
    expect(t.last()).toContain("No code changes since this video was made");
    expect(t.last()).toContain("Open the video");
    expect(await next(true)).toMatchObject({ status: "done" });
    expect(render).toHaveBeenCalledTimes(1);
  });

  it("makes a new video when the code changed", async () => {
    const files = [{ ...(CODE[0] as (typeof CODE)[number]) }];
    const t = setup({ files });
    await run(t.base);
    files[0] = { ...(files[0] as (typeof CODE)[number]), patch: `${CODE[0]?.patch}\n+audit(ip);` };
    const render = vi.fn(async () => video());
    const comment = new StatusComment(t.base.octokit, "acme", "api", 42);
    await comment.load();
    expect(await run({ ...t.base, comment, render })).toMatchObject({ status: "done" });
    expect(render).toHaveBeenCalledTimes(1);
  });

  it("passes on a model failure, so the caller can explain it", async () => {
    const t = setup({ env: { DIFFCAST_SCRIPT_FILE: "" } });
    const model: ScriptModel = {
      name: "m",
      generate: async () => {
        throw new Error("Anthropic rejected the API key (HTTP 401). Check the secret.");
      },
    };
    await expect(run({ ...t.base, model })).rejects.toThrow(/rejected the API key/);
  });
});
