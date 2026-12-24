import type { Octokit } from "@octokit/rest";
import { describe, expect, it } from "vitest";
import { fileKind, holdsSecret, languageOf, skipReason } from "../src/context/classify.ts";
import { parsePatch, splitHunk } from "../src/context/diff.ts";
import { formatContext } from "../src/context/format.ts";
import { gatherContext, linkedIssue } from "../src/context/github.ts";
import { classifyShape, pickHunks, scoreHunk } from "../src/context/rank.ts";
import type { FileChange, Hunk } from "../src/context/types.ts";

const PATCH = [
  "@@ -1,4 +1,5 @@ function login() {",
  " const a = 1;",
  "-const b = 2;",
  "+const b = 3;",
  "+const c = 4;",
  " ",
  " return a;",
  "\\ No newline at end of file",
].join("\n");

describe("parsePatch", () => {
  it("numbers old and new lines and ignores the no-newline marker", () => {
    const [h] = parsePatch(PATCH);
    expect(h?.lines).toEqual([
      { kind: "ctx", text: "const a = 1;", oldNo: 1, newNo: 1 },
      { kind: "del", text: "const b = 2;", oldNo: 2 },
      { kind: "add", text: "const b = 3;", newNo: 2 },
      { kind: "add", text: "const c = 4;", newNo: 3 },
      { kind: "ctx", text: "", oldNo: 3, newNo: 4 },
      { kind: "ctx", text: "return a;", oldNo: 4, newNo: 5 },
    ]);
  });

  it("keeps code that looks like diff syntax", () => {
    const [h] = parsePatch("@@ -1 +1,2 @@\n---flag;\n+++count;\n+@@ not a header");
    expect(h?.lines.map((l) => [l.kind, l.text])).toEqual([
      ["del", "--flag;"],
      ["add", "++count;"],
      ["add", "@@ not a header"],
    ]);
  });

  it("handles several hunks, CRLF files and a trailing newline", () => {
    const hunks = parsePatch("@@ -1 +1 @@\n-a\r\n+b\r\n@@ -9,0 +10 @@\n+z\n");
    expect(hunks).toHaveLength(2);
    expect(hunks[0]?.lines[1]?.text).toBe("b");
    expect(hunks[1]?.lines).toEqual([{ kind: "add", text: "z", newNo: 10 }]);
  });
});

describe("splitHunk", () => {
  const file = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      i % 20 === 0 ? `+function f${i / 20}() {` : i % 20 === 19 ? "+" : `+  line${i};`,
    ).join("\n");

  it("leaves short hunks alone", () => {
    const [h] = parsePatch(PATCH);
    if (!h) throw new Error("no hunk");
    expect(splitHunk(h)).toEqual([h]);
  });

  it("splits a long new file at function starts, losing nothing", () => {
    const [h] = parsePatch(`@@ -0,0 +1,200 @@\n${file(200)}`);
    if (!h) throw new Error("no hunk");
    const parts = splitHunk(h, 60);
    expect(parts.length).toBeGreaterThan(3);
    for (const p of parts) {
      expect(p.lines.length).toBeLessThanOrEqual(60);
      expect(p.lines[0]?.text).toMatch(/^function/);
    }
    expect(parts.flatMap((p) => p.lines)).toEqual(h.lines);
    expect(parts[1]?.header).toBe("@@ -0,0 +61,60 @@");
  });

  it("names the function only on the first piece, where git found it", () => {
    const [h] = parsePatch(`@@ -0,0 +1,200 @@ function outer() {\n${file(200)}`);
    if (!h) throw new Error("no hunk");
    const parts = splitHunk(h, 60);
    expect(parts[0]?.header).toMatch(/@@ function outer\(\) \{$/);
    for (const p of parts.slice(1)) expect(p.header).toMatch(/@@$/);
  });

  it("splits code with no blank lines too, and drops pieces without changes", () => {
    const ctx = Array.from({ length: 70 }, (_, i) => ` same${i}`).join("\n");
    const [h] = parsePatch(`@@ -1,70 +1,71 @@\n${ctx}\n+new`);
    if (!h) throw new Error("no hunk");
    const parts = splitHunk(h, 60);
    expect(parts).toHaveLength(1);
    expect(parts[0]?.lines.at(-1)?.text).toBe("new");
  });
});

describe("skipReason", () => {
  it("skips lockfiles, generated, vendored and binary files", () => {
    expect(skipReason("pnpm-lock.yaml")).toBe("lockfile");
    expect(skipReason("crates/x/Cargo.lock")).toBe("lockfile");
    expect(skipReason("web/dist/app.js")).toBe("generated");
    expect(skipReason("api/user.pb.go")).toBe("generated");
    expect(skipReason("vendor/lib/a.go")).toBe("vendored");
    expect(skipReason("img/logo.png")).toBe("binary");
  });

  it("never shows files that may hold secrets, but keeps the examples", () => {
    for (const p of [
      ".env",
      "api/.env.production",
      "config/prod.env",
      ".env-production",
      ".envrc",
      "deploy/id_rsa",
      "keys/id_rsa_prod",
      "certs/server.pem",
      "ios/AuthKey_AB12.p8",
      "putty/private.ppk",
      ".npmrc",
      ".htpasswd",
      "kubeconfig",
      ".docker/config.json",
      "config/secrets.yml",
      "config/credentials.yml",
      "infra/terraform.tfvars",
    ])
      expect(skipReason(p), p).toBe("sensitive");
    for (const p of [
      ".env.example",
      "config/prod.env.sample",
      "infra/terraform.tfvars.example",
      "config/secrets.example.yml",
      "src/environment.ts",
      "src/keys.ts",
      "src/env.ts",
      "src/secrets.ts",
      "src/credentials/store.go",
    ])
      expect(skipReason(p), p).toBeUndefined();
  });

  it("judges a renamed file by its old name too", () => {
    expect(skipReason(".env.example", ".env")).toBe("sensitive");
    expect(skipReason("src/b.ts", "src/a.ts")).toBeUndefined();
  });

  it("keeps ordinary source", () => {
    for (const p of ["src/builder.ts", "src/output/index.ts", "lib/distance.py"])
      expect(skipReason(p), p).toBeUndefined();
  });

  it("keeps real code in folders called build or out, below the root", () => {
    for (const p of [
      "packages/next/src/build/webpack/plugins/next-trace-entrypoints-plugin.ts",
      "src/go/build/build.go",
      "cmd/build/main.go",
      "lib/out/writer.rb",
    ])
      expect(skipReason(p), p).toBeUndefined();
    for (const p of ["build/app.js", "out/index.html", "packages/ui/dist/index.js"])
      expect(skipReason(p), p).toBe("generated");
  });
});

describe("holdsSecret", () => {
  it.each([
    "-----BEGIN RSA PRIVATE KEY-----",
    "-----BEGIN OPENSSH PRIVATE KEY-----",
    '"private_key": "-----BEGIN PRIVATE KEY-----\\nMIIE',
    "aws_access_key_id = AKIAIOSFODNN7EXAMPLE",
    `token: "ghp_${"a".repeat(36)}"`,
    `STRIPE=sk_live_${"4eC39HqLyjWDarjtT1zdp7dc"}`,
    `ANTHROPIC_API_KEY=sk-ant-api03-${"x".repeat(30)}`,
    `key = "AIza${"S".repeat(35)}"`,
  ])("finds %s", (text) => {
    expect(holdsSecret(text)).toBe(true);
  });

  it.each([
    "const key = process.env.STRIPE_SECRET_KEY;",
    "if (token.startsWith('ghp_')) return 'github';",
    "sk_test_123 is a placeholder",
    "-----BEGIN PUBLIC KEY-----",
  ])("leaves %s alone", (text) => {
    expect(holdsSecret(text)).toBe(false);
  });
});

describe("fileKind and languageOf", () => {
  it("tells tests, docs, config, CI and source apart", () => {
    expect(fileKind("src/a.test.ts")).toBe("test");
    expect(fileKind("pkg/a_test.go")).toBe("test");
    expect(fileKind("README.md")).toBe("docs");
    expect(fileKind("doc/rg.1")).toBe("docs");
    expect(fileKind("tsconfig.json")).toBe("config");
    expect(fileKind("requirements.txt")).toBe("config");
    expect(fileKind("docker/requirements-dev.txt")).toBe("config");
    expect(fileKind("constraints.txt")).toBe("config");
    expect(fileKind("modules/core/CMakeLists.txt")).toBe("config");
    expect(fileKind("NOTES.txt")).toBe("docs");
    expect(fileKind(".github/workflows/ci.yml")).toBe("ci");
    expect(fileKind("src/a.ts")).toBe("source");
  });
  it("maps extensions to Shiki languages", () => {
    expect(languageOf("a.tsx")).toBe("tsx");
    expect(languageOf("Dockerfile")).toBe("docker");
    expect(languageOf("weird.zzz")).toBe("text");
  });
});

function fileWith(path: string, adds: string[], over: Partial<FileChange> = {}): FileChange {
  const f: FileChange = {
    path,
    status: "modified",
    additions: adds.length,
    deletions: 0,
    language: languageOf(path),
    kind: fileKind(path),
    hunks: [],
    ...over,
  };
  if (!f.skipped)
    f.hunks = [
      {
        id: "h1",
        file: path,
        header: "@@ -1 +1 @@",
        lines: adds.map((text, i) => ({ kind: "add", text, newNo: i + 1 })),
        additions: adds.length,
        deletions: 0,
        score: 0,
      },
    ];
  return f;
}
const score = (f: FileChange, title = "x") => scoreHunk(f.hunks[0] as Hunk, f, title);
const body = ["const x = 1;", "const y = 2;", "const z = 3;"];

describe("scoreHunk", () => {
  it("ranks source over tests over docs for the same change", () => {
    const src = score(fileWith("src/a.ts", body));
    const test = score(fileWith("src/a.test.ts", body));
    const docs = score(fileWith("README.md", body));
    expect(src).toBeGreaterThan(test);
    expect(test).toBeGreaterThan(docs);
  });
  it("ranks a small fix over the longer test that covers it (pallets/flask#6096)", () => {
    const title = 'Fix `.partition(":")` usage on potential IPv6 addresses';
    const rank = (path: string, patch: string) => {
      const f = fileWith(path, []);
      const [h] = parsePatch(patch);
      if (!h) throw new Error("no hunk");
      const count = (k: string) => h.lines.filter((l) => l.kind === k).length;
      return scoreHunk(
        { id: "h1", file: path, ...h, additions: count("add"), deletions: count("del"), score: 0 },
        f,
        title,
      );
    };
    const fix = rank(
      "src/flask/app.py",
      [
        "@@ -721,4 +722,6 @@ def run(",
        "         if server_name:",
        '-            sn_host, _, sn_port = server_name.partition(":")',
        '+            server_url = urlsplit(f"//{server_name}")',
        "+            sn_host = server_url.hostname",
        "+            sn_port = server_url.port",
      ].join("\n"),
    );
    const test = rank(
      "tests/test_testing.py",
      [
        "@@ -171,0 +171,13 @@ def index():",
        "+def test_session_transaction_ipv6(app):",
        '+    base_url = "http://[::1]:8000/"',
        "+    client = app.test_client()",
        "+",
        '+    @app.get("/")',
        "+    def index():",
        '+        return str(flask.session.get("value"))',
        "+",
        "+    with client.session_transaction(base_url=base_url) as sess:",
        '+        sess["value"] = 42',
        "+",
        '+    assert client.get("/", base_url=base_url).text == "42"',
        "+",
      ].join("\n"),
    );
    expect(fix).toBeGreaterThan(test);
  });
  it("raises public API and hunks the title talks about", () => {
    expect(score(fileWith("src/a.ts", ["export const x = 1;", ...body.slice(1)]))).toBeGreaterThan(
      score(fileWith("src/a.ts", body)),
    );
    const limiter = fileWith("src/limiter.ts", body);
    expect(score(limiter, "Add login limiter")).toBeGreaterThan(score(limiter, "Tidy things"));
  });
});

describe("pickHunks", () => {
  it("spreads the budget over files instead of spending it all on one", () => {
    const hunk = (id: string, file: string, score: number) => ({ id, file, score }) as Hunk;
    const long = Array.from({ length: 6 }, (_, i) => hunk(`a${i}`, "long.go", 7 - i * 0.1));
    const other = hunk("b", "other.go", 5);
    const picked = pickHunks([...long, other], 4, () => 1);
    expect(picked.has("b")).toBe(true);
    expect(picked.size).toBe(4);
  });
  it("always picks something", () => {
    const h = { id: "h1", file: "a", score: 1 } as Hunk;
    expect(pickHunks([h], 10, () => 999)).toEqual(new Set(["h1"]));
  });
});

describe("classifyShape", () => {
  const skipped = (s: FileChange["skipped"]) => fileWith("f", [], { skipped: s });
  it("recognises each shape", () => {
    expect(classifyShape([])).toBe("empty");
    expect(classifyShape([skipped("lockfile")])).toBe("lockfile-only");
    expect(classifyShape([skipped("binary"), skipped("binary")])).toBe("binary-only");
    expect(classifyShape([skipped("lockfile"), skipped("binary")])).toBe("nothing-to-show");
    expect(classifyShape([skipped("too-large")])).toBe("nothing-to-show");
    expect(classifyShape([fileWith("README.md", body), skipped("lockfile")])).toBe("docs-only");
    expect(classifyShape([fileWith("README.md", body), fileWith("requirements.txt", body)])).toBe(
      "normal",
    );
    // A code file GitHub sent without a diff still changed.
    const hidden = fileWith("src/big.ts", [], { skipped: "too-large", additions: 9000 });
    expect(classifyShape([fileWith("README.md", body), hidden])).toBe("normal");
    const image = fileWith("docs/shot.png", [], { skipped: "binary" });
    expect(classifyShape([fileWith("docs/guide.md", body), image])).toBe("docs-only");
    expect(classifyShape([fileWith("src/a.ts", body), fileWith("README.md", body)])).toBe("normal");
    expect(classifyShape([fileWith("src/a.ts", body, { additions: 5000 })])).toBe("huge");
    expect(classifyShape(Array.from({ length: 41 }, () => fileWith("src/a.ts", body)))).toBe(
      "huge",
    );
  });
});

describe("linkedIssue on hostile text", () => {
  it("stays fast on long runs of spaces", () => {
    const body = `fix${" ".repeat(65_000)}x fixes${" ".repeat(30_000)}`;
    const t0 = performance.now();
    expect(linkedIssue(body, "acme", "api")).toBeUndefined();
    expect(performance.now() - t0).toBeLessThan(500);
  });

  it("still reads the usual forms", () => {
    for (const s of ["Fixes #3", "fixes: #3", "Closes  #3", "resolves : #3"])
      expect(linkedIssue(s, "acme", "api")?.number, s).toBe(3);
    expect(linkedIssue("fix#3", "acme", "api")).toBeUndefined();
  });
});

describe("linkedIssue", () => {
  it("reads #N, owner/repo#N and full URLs", () => {
    const me = { owner: "acme", repo: "api" };
    expect(linkedIssue("Closes #12", "acme", "api")).toEqual({ ...me, number: 12 });
    expect(linkedIssue("fixes: #12.", "acme", "api")).toEqual({ ...me, number: 12 });
    expect(linkedIssue("Resolves other/lib#3", "acme", "api")).toEqual({
      owner: "other",
      repo: "lib",
      number: 3,
    });
    expect(linkedIssue("Fixes https://github.com/pallets/flask/issues/6093", "x", "y")).toEqual({
      owner: "pallets",
      repo: "flask",
      number: 6093,
    });
  });
  it("ignores plain mentions and template comments", () => {
    expect(linkedIssue("See #12", "a", "b")).toBeUndefined();
    expect(linkedIssue("<!-- e.g. Closes #123 -->\nText", "a", "b")).toBeUndefined();
    expect(linkedIssue("", "a", "b")).toBeUndefined();
  });
});

// ---- gatherContext against a fake GitHub ---------------------------------------------------

const http = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });

function fakeGitHub(over: {
  files?: unknown[];
  issue?: () => unknown;
  checks?: () => unknown[];
  content?: () => unknown;
}) {
  const endpoints = {
    files: () => over.files ?? [],
    commits: () => [{ commit: { message: "feat: limit logins\n\nbody" } }],
    checks: over.checks ?? (() => []),
  };
  return {
    pulls: {
      get: async () => ({
        data: {
          title: "Limit logins",
          body: "Closes #5",
          user: { login: "sam" },
          base: { ref: "main", repo: { full_name: "acme/api", private: true } },
          head: { ref: "limit", sha: "abc", repo: { full_name: "acme/api" } },
          additions: 2,
          deletions: 1,
        },
      }),
      listFiles: "files",
      listCommits: "commits",
    },
    checks: { listForRef: "checks" },
    issues: {
      get: async () => ({ data: over.issue ? over.issue() : { title: "Brute force", body: null } }),
    },
    repos: {
      getContent: async () => ({
        data: over.content
          ? over.content()
          : { type: "file", content: Buffer.from("l1\nl2\nl3\nl4\nl5\nl6\nl7").toString("base64") },
      }),
    },
    paginate: async (name: keyof typeof endpoints) => endpoints[name](),
  } as unknown as Octokit;
}

const loginFile = {
  filename: "src/login.ts",
  status: "modified",
  additions: 2,
  deletions: 1,
  patch: "@@ -3,2 +3,3 @@\n l3\n-old\n+l4\n+l5",
};

describe("gatherContext", () => {
  it("collects the PR, issue, commits, CI and code around the hunk", async () => {
    const gh = fakeGitHub({
      files: [loginFile],
      checks: () => [
        { name: "test", status: "completed", conclusion: "success", details_url: "x/runs/1/job/2" },
        { name: "lint", status: "completed", conclusion: "failure", details_url: "x/runs/1/job/3" },
        {
          name: "diffcast",
          status: "in_progress",
          conclusion: null,
          details_url: "x/runs/99/job/4",
        },
      ],
    });
    const ctx = await gatherContext(gh, "acme", "api", 1, { ownRunId: "99" });
    expect(ctx.linkedIssue).toEqual({ number: 5, title: "Brute force", body: "" });
    // Its own run is not counted as a pending check.
    expect(ctx.ci).toEqual({ passed: 1, failed: 1, pending: 0, failedNames: ["lint"] });
    expect(ctx.files[0]?.hunks[0]?.around).toEqual({ before: ["l1", "l2"], after: ["l6", "l7"] });
    expect(ctx.shape).toBe("normal");
    expect(ctx.notes).toEqual([]);
  });

  it("carries on without what it may not read, and says so", async () => {
    const deny = () => {
      throw http(403);
    };
    const gh = fakeGitHub({ files: [loginFile], issue: deny, checks: deny, content: deny });
    const ctx = await gatherContext(gh, "acme", "api", 1);
    expect(ctx.linkedIssue).toBeUndefined();
    expect(ctx.ci).toBeUndefined();
    expect(ctx.notes.join("\n")).toMatch(/issues: read/);
    expect(ctx.notes.join("\n")).toMatch(/checks: read/);
    expect(ctx.notes).toHaveLength(3);
  });

  it("marks files without a patch, and keeps secrets out of the prompt", async () => {
    const gh = fakeGitHub({
      files: [
        loginFile,
        { filename: "big.sql", status: "added", additions: 90000, deletions: 0 },
        {
          filename: "moved.ts",
          status: "renamed",
          previous_filename: "a.ts",
          additions: 0,
          deletions: 0,
        },
        {
          filename: ".env",
          status: "added",
          additions: 1,
          deletions: 0,
          patch: "@@ -0,0 +1 @@\n+KEY=hunter2",
        },
      ],
    });
    const ctx = await gatherContext(gh, "acme", "api", 1);
    expect(ctx.files.map((f) => f.skipped)).toEqual([
      undefined,
      "too-large",
      "no-patch",
      "sensitive",
    ]);
    const { text } = formatContext(ctx);
    expect(text).not.toContain("hunter2");
    expect(text).toContain(".env [added, +1 -0] (not shown: sensitive)");
  });

  it("keeps secrets out when a secret file is renamed or a key is pasted into code", async () => {
    const key = `sk_live_${"4eC39HqLyjWDarjtT1zdp7dc"}`;
    const gh = fakeGitHub({
      files: [
        loginFile,
        {
          filename: ".env.example",
          previous_filename: ".env",
          status: "renamed",
          additions: 1,
          deletions: 1,
          patch: `@@ -1 +1 @@\n-STRIPE_SECRET=${key}\n+STRIPE_SECRET=`,
        },
        {
          filename: "src/pay.ts",
          status: "modified",
          additions: 1,
          deletions: 0,
          patch: `@@ -1,1 +1,2 @@\n const a = 1;\n+const stripe = new Stripe("${key}");`,
        },
      ],
    });
    const ctx = await gatherContext(gh, "acme", "api", 1);
    expect(ctx.files.map((f) => f.skipped)).toEqual([undefined, "sensitive", "sensitive"]);
    expect(formatContext(ctx).text).not.toContain(key);
  });
});

describe("formatContext", () => {
  it("keeps the most important hunks inside the budget and lists the rest", async () => {
    const long = (name: string) => ({
      filename: name,
      status: "added",
      additions: 50,
      deletions: 0,
      patch: `@@ -0,0 +1,50 @@\n${Array.from({ length: 50 }, (_, i) => `+export const v${i} = ${i};`).join("\n")}`,
    });
    const gh = fakeGitHub({ files: [long("docs/a.md"), long("src/a.ts"), long("src/a.test.ts")] });
    const ctx = await gatherContext(gh, "acme", "api", 1);
    const p = formatContext(ctx, { diffBudget: 2000 });
    expect([...p.shown.values()].map((s) => s.hunk.file)).toEqual(["src/a.ts"]);
    expect(p.omitted.map((h) => h.file)).toEqual(["docs/a.md", "src/a.test.ts"]);
    expect(p.text).toContain("- docs/a.md: 1 more (+50 -0)");
  });

  it("lets new code through when a PR mostly deletes files", async () => {
    const rows = (sign: string) =>
      Array.from({ length: 300 }, (_, i) => `${sign}export function old${i}() {}`).join("\n");
    const gone = (n: number) => ({
      filename: `src/old${n}.ts`,
      status: "removed",
      additions: 0,
      deletions: 300,
      patch: `@@ -1,300 +0,0 @@\n${rows("-")}`,
    });
    const gh = fakeGitHub({ files: [...Array.from({ length: 30 }, (_, n) => gone(n)), loginFile] });
    const ctx = await gatherContext(gh, "acme", "api", 1);
    const p = formatContext(ctx, { diffBudget: 12_000 });
    expect([...p.shown.values()].some((s) => s.hunk.file === "src/login.ts")).toBe(true);
    expect(p.text.length).toBeLessThan(20_000);
  });

  it("cuts very long lines", async () => {
    const data = `const d = "${"x".repeat(5000)}";`;
    const gh = fakeGitHub({ files: [{ ...loginFile, patch: `@@ -0,0 +1 @@\n+${data}` }] });
    const p = formatContext(await gatherContext(gh, "acme", "api", 1));
    expect(Math.max(...p.text.split("\n").map((l) => l.length))).toBeLessThan(300);
  });
});
