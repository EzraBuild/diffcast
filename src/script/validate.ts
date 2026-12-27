import type { PromptContext } from "../context/format.ts";
import { fileCount, type PullRequestContext } from "../context/types.ts";
import type { Scene, Script, Sentence } from "./schema.ts";

export const MIN_WORDS = 50;
export const MAX_WORDS = 145;
const SOURCES = ["pr", "issue", "commits", "ci"];

/** Something wrong with a script, and where, so a bad sentence can be cut on its own. */
export interface Problem {
  message: string;
  scene?: number;
  part?: "narration" | "items" | "title" | "subtitle" | "summary";
  index?: number;
}

export const countWords = (s: string) => s.replace(/`/g, "").split(/\s+/).filter(Boolean).length;

export const narrationWords = (script: Script) =>
  script.scenes.flatMap((s) => s.narration).reduce((n, x) => n + countWords(x.text), 0);

/** Text behind each ref, used to check that names and numbers really appear there. */
export function refTexts(ctx: PullRequestContext, shown: PromptContext): Map<string, string> {
  const m = new Map<string, string>();
  const size = `${fileCount(ctx)} files, +${ctx.additions} -${ctx.deletions}, ${ctx.commits.length} commits`;
  const files = ctx.files.map((f) => f.path).join("\n");
  const who = `${ctx.author} ${ctx.headRef} ${ctx.baseRef}`;
  m.set("pr", [ctx.title, ctx.body, size, who, files].join("\n"));
  if (ctx.linkedIssue) {
    const { number, title, body } = ctx.linkedIssue;
    m.set("issue", `#${number} ${title}\n${body}`);
  }
  if (ctx.commits.length) m.set("commits", ctx.commits.join("\n"));
  if (ctx.ci) {
    const { passed, failed, pending, failedNames } = ctx.ci;
    const names = failedNames.join(" ");
    m.set("ci", `${passed} passed ${failed} failed ${pending} pending ${names}`);
  }
  for (const [id, s] of shown.shown) {
    const { before = [], after = [] } = s.hunk.around ?? {};
    const code = [...before, ...s.rows.map((r) => r.text), ...after].join("\n");
    // Only the code part of "@@ -1,5 +1,7 @@ def run(": its numbers would match anything.
    const section = s.hunk.header.replace(/^@@.*?@@/, "");
    m.set(id, `${s.hunk.file}\n${section}\n${code}`);
  }
  return m;
}

const NAMES_OK = /^(GitHub|GitLab|JavaScript|TypeScript|OAuth|macOS|iOS|GraphQL|PostgreSQL|MySQL)$/;

/** A file name such as cache.py: what a voice would say for a file. */
const FILE_LIKE =
  /^[\w-]+\.(py|ts|tsx|jsx|go|rs|rb|java|kt|swift|cs|cpp|hpp|php|scala|ex|exs|sql|sh|ya?ml|toml|json|md|proto)$/;

/** Words outside backticks that look like code: camelCase, snake_case, call(), a.py, --flag. */
function codeLikeWords(text: string): string[] {
  const plain = text.replace(/`[^`]*`/g, " ");
  const words = (plain.match(/[A-Za-z_$][\w$]*(?:\(\))?/g) ?? []).filter(
    (w) => (/[a-z][A-Z]/.test(w) || /\w_\w/.test(w) || w.endsWith("()")) && !NAMES_OK.test(w),
  );
  const files = (plain.match(/[\w-]+\.[a-z]+\b/g) ?? []).filter((w) => FILE_LIKE.test(w));
  const flags = plain.match(/(?<![\w-])--[a-z][\w-]*/g) ?? [];
  return [...words, ...files, ...flags];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * True when `name` is in `source` as a whole name: `validate` is not in `invalidateSession`
 * or `validateSession`, which mean something else. A snake_case prefix counts:
 * `disable_joins` names the family of `disable_joins_association_scope`.
 */
export function hasName(source: string, name: string): boolean {
  const bare = name.replace(/\(\)$/, "");
  if (!source.includes(bare)) return false;
  const start = /^[\w$]/.test(bare) ? "(?<![\\w$])" : "";
  const end = /[\w$]$/.test(bare) ? "(?![A-Za-z0-9$])" : "";
  return new RegExp(`${start}${escapeRe(bare)}${end}`).test(source);
}

const contains = (text: string, n: string) =>
  new RegExp(`(^|[^0-9.])${n.replaceAll(".", "\\.")}(?![0-9]|\\.[0-9])`).test(text);

/** True when the number is in the text, also as "18k" for 18,000 or `(3, 11)` for 3.11. */
function hasNumber(text: string, n: string): boolean {
  if (contains(text, n)) return true;
  const plain = text.replace(/(?<=\d)[,_](?=\d{3})/g, "");
  if (contains(plain, n)) return true;
  if (/^\d+000$/.test(n) && new RegExp(`\\b${n.slice(0, -3)}k`, "i").test(text)) return true;
  return n.includes(".") && text.replace(/(?<=\d),\s*(?=\d)/g, ".").includes(n);
}

/** Checks names and numbers in `text` against `source`. `all` only improves the hint. */
function checkFacts(text: string, source: string, all: string): string[] {
  const out: string[] = [];
  const missing = (name: string) =>
    all.includes(name)
      ? `\`${name}\` is not in the cited refs, but it is elsewhere in the PR: cite that hunk.`
      : `\`${name}\` does not appear in the PR. Remove it.`;
  for (const m of text.matchAll(/`([^`]+)`/g)) {
    const name = m[1]?.trim() ?? "";
    if (name && !hasName(source, name)) out.push(missing(name));
  }
  for (const w of codeLikeWords(text)) if (!hasName(source, w)) out.push(missing(w));
  out.push(...checkNumbers(text, source));
  return out;
}

/**
 * Every number must be in the source, units included: "300ms" and "10x" are checked as
 * 300 and 10. Ordinals ("1st") and names with digits ("v2", "h1") are not numbers.
 *
 * `testStep` lets a test step choose its own values: a small count ("send 6 requests"), or
 * one past a number in the PR, the usual boundary test ("pass 1001 characters" for a limit
 * of 1000).
 */
function checkNumbers(text: string, source: string, o: { testStep?: boolean } = {}): string[] {
  const plain = text.replace(/`[^`]*`/g, " ").replace(/(?<=\d),(?=\d{3}\b)/g, "");
  const out: string[] = [];
  for (const m of plain.matchAll(/(?<![\w.])\d+(?:\.\d+)*(?![\d.]*\d)(?!st\b|nd\b|rd\b|th\b)/g)) {
    const n = m[0];
    if (o.testStep && (/^\d$|^10$/.test(n) || nextTo(source, n))) continue;
    if (!hasNumber(source, n)) out.push(`the number ${n} is not in the cited refs`);
  }
  return out;
}

/** True when the whole number just below or above `n` is in the source. */
function nextTo(source: string, n: string): boolean {
  if (!/^\d+$/.test(n)) return false;
  const v = BigInt(n);
  return hasNumber(source, String(v - 1n)) || hasNumber(source, String(v + 1n));
}

/**
 * Checks an instruction such as "run with `--threads 1`". The values are the reviewer's to
 * choose, but every name in it must exist in the PR.
 */
function checkInstruction(text: string, all: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/`([^`]+)`/g)) {
    const code = m[1] ?? "";
    if (all.includes(code)) continue;
    for (const name of code.match(/[A-Za-z_][\w.-]*[\w]/g) ?? [])
      if (name.length > 2 && !all.includes(name))
        out.push(`\`${name}\` in \`${code}\` does not appear in the PR. Remove it.`);
  }
  for (const w of codeLikeWords(text))
    if (!all.includes(w.replace(/\(\)$/, "")))
      out.push(`\`${w}\` does not appear in the PR. Remove it.`);
  return out;
}

/** Backticked text a voice cannot say: expressions, operators, long paths of symbols. */
function unspeakable(text: string): string[] {
  return [...text.matchAll(/`([^`]+)`/g)]
    .map((m) => m[1] ?? "")
    .filter((s) => /[=<>!&|{};]|\(.+\)/.test(s) || s.trim().split(/\s+/).length > 4);
}

/** Words that fit any PR: a sentence made only of these says nothing about this one. */
const GENERIC = new Set(
  `a an the to and or that this these it its all any every each of for on in with as is are be
  before after then again still no nothing everything there should will can now so if when them they
  run rerun test tests testing suite suites spec specs unit integration existing full entire whole
  local locally ci build builds lint checks check verify confirm ensure make sure pass passes passed
  passing green succeed succeeds successfully success work works working correctly properly expected
  intended fine break breaks broken regression regressions change changes changed code pr pull request
  review merge merging new added behaviour behavior behave behaves fail fails failures`.split(
    /\s+/,
  ),
);

/**
 * True for "Run the test suite to verify all checks pass": no name, number or quote, and
 * nothing a reviewer could act on. Such a step names nothing, so the fact checks pass it.
 */
export function saysNothing(text: string): boolean {
  if (/[`\d"]/.test(text)) return false;
  const words = text.toLowerCase().match(/[a-z][a-z'-]*/g) ?? [];
  return words.length > 0 && words.every((w) => GENERIC.has(w));
}

/** Checks a script against the PR. Messages are written for the model to act on. */
export function validateScript(
  script: Script,
  ctx: PullRequestContext,
  shown: PromptContext,
): Problem[] {
  const problems: Problem[] = [];
  const texts = refTexts(ctx, shown);
  // What the PR says. The prompt's own row numbers and headers are not facts about the PR.
  const refs = [...texts.values()].join("\n");
  const all = [refs, shown.text].join("\n");
  const scenes = script.scenes;
  const add = (message: string, at: Omit<Problem, "message"> = {}) =>
    problems.push({ message, ...at });

  if (scenes.length < 3 || scenes.length > 8) add(`${scenes.length} scenes; use 3 to 8`);
  if (scenes[0]?.type !== "intro") add("the first scene must be the intro");
  for (const t of ["intro", "overview", "diagram", "risks", "test"] as const)
    if (scenes.filter((s) => s.type === t).length > 1) add(`more than one ${t} scene`);
  if (!scenes.some((s) => s.type === "code")) add("no code scene; show at least one hunk");
  const total = narrationWords(script);
  if (total > MAX_WORDS) add(`narration is ${total} words; the limit is ${MAX_WORDS}`);
  if (total < MIN_WORDS) add(`narration is ${total} words; use at least ${MIN_WORDS}`);
  const summary = { part: "summary" } as const;
  if (countWords(script.summary) > 60) add("the summary is longer than 60 words", summary);
  for (const f of checkFacts(script.summary, refs, all)) add(`summary: ${f}`, summary);

  scenes.forEach((scene, i) => {
    const where = `scene ${i + 1} (${scene.type})`;
    const sentence = (s: Sentence, part: "narration" | "items", j: number) => {
      const at = { scene: i, part, index: j };
      const here = `${where} ${part === "narration" ? "sentence" : "item"} ${j + 1}`;
      if (!s.text.trim()) add(`${here}: empty`, at);
      if (countWords(s.text) > 28) add(`${here}: longer than 28 words`, at);
      if (s.refs.length === 0) add(`${here}: no refs. Cite what it is based on.`, at);
      if (saysNothing(s.text))
        add(
          `${here}: "${s.text.trim()}" fits any PR. Name the test, command, value or behaviour to check, from this PR, or remove it.`,
          at,
        );
      const cited: string[] = [];
      for (const r of s.refs) {
        const t = texts.get(r);
        if (t !== undefined) cited.push(t);
        else
          add(`${here}: unknown ref "${r}"${SOURCES.includes(r) ? " (this PR has none)" : ""}`, at);
      }
      // Test steps may use values of the reviewer's choosing, but what they expect to see
      // must come from the PR.
      const wrong =
        scene.type !== "test"
          ? checkFacts(s.text, cited.join("\n"), all)
          : part === "narration"
            ? // "Send 6 requests" is the tester's choice; "expect a 503" is a claim.
              [...checkInstruction(s.text, all), ...checkNumbers(s.text, refs, { testStep: true })]
            : checkInstruction(s.text, all);
      for (const f of wrong) add(`${here}: ${f}`, at);
      if (part === "narration")
        for (const u of unspeakable(s.text))
          add(`${here}: a voice can't read \`${u}\`. Name the code instead.`, at);
    };

    if (scene.narration.length === 0) add(`${where}: no narration`, { scene: i });
    for (let j = 3; j < scene.narration.length; j++)
      add(`${where}: more than 3 narration sentences`, { scene: i, part: "narration", index: j });
    if (countWords(scene.title) > 7)
      add(`${where}: title is longer than 6 words`, { scene: i, part: "title" });
    if (countWords(scene.subtitle) > 10)
      add(`${where}: subtitle is longer than 8 words`, { scene: i, part: "subtitle" });
    for (const part of ["title", "subtitle"] as const)
      for (const f of checkFacts(scene[part], refs, all))
        add(`${where} ${part}: ${f}`, { scene: i, part });
    scene.narration.forEach((s, j) => {
      sentence(s, "narration", j);
    });
    scene.items.forEach((s, j) => {
      sentence(s, "items", j);
    });

    if (scene.type === "code") checkCode(scene, shown, where, i, add);
    else if (scene.type === "diagram") checkDiagram(scene, refs, all, where, i, add);
    if ((scene.type === "risks" || scene.type === "test") && scene.items.length === 0)
      add(`${where}: list at least one item`, { scene: i });
  });
  return problems;
}

type Add = (message: string, at?: Omit<Problem, "message">) => void;

function checkCode(scene: Scene, shown: PromptContext, where: string, i: number, add: Add) {
  const hunk = shown.shown.get(scene.hunk);
  if (!hunk) {
    add(`${where}: "${scene.hunk}" is not one of the diff hunks shown to you`, { scene: i });
    return;
  }
  const max = hunk.rows.length;
  if (scene.focus.length < 1 || scene.focus.length > 3) add(`${where}: use 1 to 3 focus ranges`);
  for (const f of scene.focus)
    if (f.from < 1 || f.to > max || f.from > f.to)
      add(`${where}: focus ${f.from}-${f.to} is outside rows 1-${max} of ${scene.hunk}`);
  if (!scene.narration.some((s) => s.refs.includes(scene.hunk)))
    add(`${where}: the narration must cite ${scene.hunk}, the hunk on screen`, { scene: i });
}

function checkDiagram(scene: Scene, refs: string, all: string, where: string, i: number, add: Add) {
  const at = { scene: i };
  const ids = new Set(scene.nodes.map((n) => n.id));
  if (scene.nodes.length < 2 || scene.nodes.length > 6) add(`${where}: use 2 to 5 boxes`, at);
  if (scene.edges.length === 0) add(`${where}: no arrows`, at);
  for (const e of scene.edges)
    if (!ids.has(e.from) || !ids.has(e.to))
      add(`${where}: arrow ${e.from} to ${e.to} uses an unknown box`, at);
  const lower = all.toLowerCase();
  for (const n of scene.nodes)
    if (!lower.includes(n.label.replaceAll("`", "").toLowerCase()))
      add(`${where}: the box "${n.label}" is not named in the PR`, at);
  // Arrow labels are drawn on screen, so they are held to the same rule as any text.
  for (const e of scene.edges)
    for (const f of checkFacts(e.label ?? "", refs, all))
      add(`${where}: arrow label "${e.label}": ${f}`, at);
}

/**
 * Fixes slips that need no judgement, so they don't cost a repair turn: focus ranges that
 * run past the hunk, fields that don't belong to the scene type, too many items.
 */
export function normalizeScript(script: Script, shown: PromptContext): Script {
  const scenes = script.scenes.map((s): Scene => {
    const rows = s.type === "code" ? shown.shown.get(s.hunk)?.rows.length : undefined;
    const focus = rows
      ? s.focus
          .map((f) => ({
            from: Math.max(1, Math.round(f.from)),
            to: Math.min(rows, Math.round(f.to)),
          }))
          .filter((f) => f.from <= f.to)
          .slice(0, 3)
      : s.focus;
    const list = s.type === "risks" || s.type === "test";
    return {
      ...s,
      title: s.title.trim(),
      subtitle: s.subtitle.trim(),
      hunk: s.type === "code" ? s.hunk : "",
      focus: s.type !== "code" ? [] : rows && !focus.length ? [{ from: 1, to: rows }] : focus,
      items: list ? s.items.slice(0, 3) : [],
      nodes: s.type === "diagram" ? s.nodes : [],
      edges: s.type === "diagram" ? s.edges : [],
    };
  });
  return { ...script, scenes };
}

/**
 * Last resort after the repairs: cut what still fails instead of showing it. Returns
 * undefined when the problem is the script as a whole, or too little would be left.
 */
export function pruneScript(script: Script, problems: Problem[]): Script | undefined {
  const bad = (i: number, part: Problem["part"], j?: number) =>
    problems.some((p) => p.scene === i && p.part === part && p.index === j);
  const scenes = script.scenes.flatMap((s, i) => {
    if (bad(i, undefined)) return [];
    const scene: Scene = {
      ...s,
      title: bad(i, "title") ? "" : s.title,
      subtitle: bad(i, "subtitle") ? "" : s.subtitle,
      narration: s.narration.filter((_, j) => !bad(i, "narration", j)),
      items: s.items.filter((_, j) => !bad(i, "items", j)),
    };
    // A list with nothing left, or code that nothing on screen explains, is not shown.
    if ((s.type === "risks" || s.type === "test") && scene.items.length === 0) return [];
    if (s.type === "code" && !scene.narration.some((n) => n.refs.includes(s.hunk))) return [];
    return scene.narration.length ? [scene] : [];
  });
  // The summary is rebuilt from the intro, whose sentences passed on their own.
  const intro = scenes[0]?.type === "intro" ? scenes[0] : undefined;
  const summary =
    problems.some((p) => p.part === "summary") && intro
      ? intro.narration.map((n) => n.text).join(" ")
      : script.summary;
  const pruned = { ...script, summary, scenes };
  // Too long: the overview and diagram are the scenes a reviewer misses least.
  for (const type of ["diagram", "overview"] as const)
    if (narrationWords(pruned) > MAX_WORDS)
      pruned.scenes = pruned.scenes.filter((s) => s.type !== type);
  return scenes.some((s) => s.type === "code") && scenes[0]?.type === "intro" ? pruned : undefined;
}
