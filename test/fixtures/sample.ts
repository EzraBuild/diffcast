/** A small made-up PR with every scene type. Used by tests and by the render benchmark. */
import { fileKind, languageOf, skipReason } from "../../src/context/classify.ts";
import { parsePatch } from "../../src/context/diff.ts";
import { classifyShape, scoreHunk } from "../../src/context/rank.ts";
import type { FileChange, FileStatus, Hunk, PullRequestContext } from "../../src/context/types.ts";
import type { Scene, Script, Sentence } from "../../src/script/schema.ts";

const LIMITER = `@@ -0,0 +1,18 @@
+const WINDOW_MS = 60_000;
+const MAX_ATTEMPTS = 5;
+
+const attempts = new Map<string, number[]>();
+
+/** Counts a login attempt and says whether it may go ahead. */
+export function checkLogin(ip: string, now = Date.now()) {
+  const recent = (attempts.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
+  const [first] = recent;
+  if (first !== undefined && recent.length >= MAX_ATTEMPTS) {
+    const retryAfter = Math.ceil((first + WINDOW_MS - now) / 1000);
+    return { allowed: false, retryAfter };
+  }
+  recent.push(now);
+  attempts.set(ip, recent);
+  return { allowed: true, retryAfter: 0 };
+}
+`;

const LOGIN = `@@ -1,9 +1,18 @@
 import { verifyPassword } from "./password";
+import { checkLogin } from "./limiter";
 
 export async function login(req: Request) {
   const { email, password } = await req.json();
-  const user = await db.users.find(email);
+  const ip = req.headers.get("x-forwarded-for") ?? "unknown";
+  const gate = checkLogin(ip);
+  if (!gate.allowed) {
+    return new Response("Too many attempts", {
+      status: 429,
+      headers: { "Retry-After": String(gate.retryAfter) },
+    });
+  }
+  const user = await db.users.findByEmail(email);
   if (!user || !(await verifyPassword(user, password))) {
     return new Response("Invalid login", { status: 401 });
   }`;

const TEST = `@@ -10,3 +10,9 @@ describe("login", () => {
   });
+
+  it("blocks the sixth attempt", async () => {
+    for (let i = 0; i < 5; i++) await login(badPassword());
+    const res = await login(badPassword());
+    expect(res.status).toBe(429);
+  });
 });`;

function buildFiles(title: string): FileChange[] {
  let id = 0;
  const sources: Array<[string, FileStatus, string | undefined, number, number]> = [
    ["src/auth/limiter.ts", "added", LIMITER, 18, 0],
    ["src/auth/login.ts", "modified", LOGIN, 11, 1],
    ["test/login.test.ts", "modified", TEST, 6, 0],
    ["pnpm-lock.yaml", "modified", undefined, 212, 40],
  ];
  return sources.map(([path, status, patch, additions, deletions]) => {
    const file: FileChange = {
      path,
      status,
      additions,
      deletions,
      language: languageOf(path),
      kind: fileKind(path),
      hunks: [],
    };
    const skipped = skipReason(path);
    if (skipped) file.skipped = skipped;
    for (const h of parsePatch(patch ?? "")) {
      const count = (kind: string) => h.lines.filter((l) => l.kind === kind).length;
      const hunk: Hunk = {
        id: `h${++id}`,
        file: path,
        ...h,
        additions: count("add"),
        deletions: count("del"),
        score: 0,
      };
      hunk.score = scoreHunk(hunk, file, title);
      file.hunks.push(hunk);
    }
    return file;
  });
}

export function sampleContext(over: Partial<PullRequestContext> = {}): PullRequestContext {
  const title = "Limit login attempts per address";
  const files = buildFiles(title);
  return {
    repo: "acme/api",
    number: 42,
    title,
    body: "Repeated failed sign-ins from one address could run forever. This allows 5 a minute.\n\nCloses #31",
    author: "sam",
    baseRef: "main",
    headRef: "login-rate-limit",
    headSha: "0123456789abcdef0123456789abcdef01234567",
    isFork: false,
    isPrivate: true,
    commits: ["feat: limit login attempts per address"],
    linkedIssue: { number: 31, title: "Login can be brute-forced", body: "No limit on attempts." },
    ci: { passed: 4, failed: 0, pending: 0, failedNames: [] },
    files,
    additions: 247,
    deletions: 41,
    shape: classifyShape(files),
    notes: [],
    ...over,
  };
}

const say = (text: string, ...refs: string[]): Sentence => ({ text, refs });
const scene = (over: Partial<Scene> & Pick<Scene, "type" | "title" | "narration">): Scene => ({
  subtitle: "",
  hunk: "",
  focus: [],
  items: [],
  nodes: [],
  edges: [],
  ...over,
});

export const sampleScript = (): Script => ({
  summary: "Limits login attempts to 5 a minute per address, so passwords can't be brute-forced.",
  scenes: [
    scene({
      type: "intro",
      title: "Rate limiting on login",
      subtitle: "5 tries a minute per address",
      narration: [
        say("Login attempts are now limited to 5 a minute for each address.", "pr", "h1"),
        say("Before, failed sign-ins from one address could run forever.", "pr"),
      ],
    }),
    scene({
      type: "overview",
      title: "One new file",
      subtitle: "used by the login route",
      narration: [
        say("The limiter is a new file, `limiter.ts`.", "h1"),
        say("`login.ts` calls it, and `login.test.ts` covers the block.", "h2", "h3"),
      ],
    }),
    scene({
      type: "code",
      title: "A sliding window",
      subtitle: "kept in memory",
      hunk: "h1",
      focus: [
        { from: 1, to: 4 },
        { from: 8, to: 13 },
      ],
      narration: [
        say("`checkLogin` keeps recent attempts for each address in a map.", "h1"),
        say("After 5 in one window it refuses, and says how long to wait.", "h1"),
      ],
    }),
    scene({
      type: "code",
      title: "The limiter runs first",
      subtitle: "before the password check",
      hunk: "h2",
      focus: [
        { from: 7, to: 8 },
        { from: 9, to: 14 },
      ],
      narration: [
        say("The login route asks the limiter before it looks up the user.", "h2"),
        say("A blocked request gets a 429 with a `Retry-After` header.", "h2"),
      ],
    }),
    scene({
      type: "diagram",
      title: "Where the limiter sits",
      nodes: [
        { id: "a", label: "login" },
        { id: "b", label: "checkLogin" },
        { id: "c", label: "verifyPassword" },
      ],
      edges: [
        { from: "a", to: "b", label: "address" },
        { from: "b", to: "a", label: "allowed" },
        { from: "a", to: "c", label: "if allowed" },
      ],
      narration: [say("The password check only runs when `checkLogin` allows it.", "h2")],
    }),
    scene({
      type: "risks",
      title: "Counts live in memory",
      subtitle: "each server has its own",
      narration: [
        say("The address comes from `x-forwarded-for`, which a client can set itself.", "h2"),
      ],
      items: [
        say("`x-forwarded-for` can be faked unless a trusted proxy sets it.", "h2"),
        say("Attempts are kept in a map, so they reset on every deploy.", "h1"),
        say("Requests without the header all share the address `unknown`.", "h2"),
      ],
    }),
    scene({
      type: "test",
      title: "Six wrong passwords",
      subtitle: "the last one is blocked",
      narration: [say("Send 6 wrong passwords from one address and expect a 429.", "h3")],
      items: [
        say("Run the new test in `login.test.ts`.", "h3"),
        say("Send 6 wrong passwords and check for status `429`.", "h3"),
        say("Wait for the `Retry-After` time and log in normally.", "h2"),
      ],
    }),
  ],
});
