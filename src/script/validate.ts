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
  part?: "narration" | "items" | "title" | "subtitle";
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
  m.set("pr", [ctx.title, ctx.body, size, files].join("\n"));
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

/** Words outside backticks that look like code: camelCase, snake_case, call(). */
function codeLikeWords(text: string): string[] {
  const plain = text.replace(/`[^`]*`/g, " ");
  const found = plain.match(/[A-Za-z_$][\w$]*(?:\(\))?/g) ?? [];
  return found.filter(
    (w) => (/[a-z][A-Z]/.test(w) || /\w_\w/.test(w) || w.endsWith("()")) && !NAMES_OK.test(w),
  );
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
    if (name && !source.includes(name) && !source.includes(name.replace(/\(\)$/, "")))
      out.push(missing(name));
  }
  for (const w of codeLikeWords(text)) {
    if (!source.includes(w.replace(/\(\)$/, ""))) out.push(missing(w));
  }
  const plain = text.replace(/`[^`]*`/g, " ").replace(/(?<=\d),(?=\d{3}\b)/g, "");
  for (const m of plain.matchAll(/(?<![\w.])\d+(?:\.\d+)*(?![\w])/g)) {
    if (!hasNumber(source, m[0])) out.push(`the number ${m[0]} is not in the cited refs`);
  }
  return out;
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

/** Checks a script against the PR. Messages are written for the model to act on. */
export function validateScript(
  script: Script,
  ctx: PullRequestContext,
  shown: PromptContext,
): Problem[] {
  const problems: Problem[] = [];
  const texts = refTexts(ctx, shown);
  const all = [...texts.values(), shown.text].join("\n");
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
  if (countWords(script.summary) > 60) add("the summary is longer than 60 words");
  for (const f of checkFacts(script.summary, all, all)) add(`summary: ${f}`);

  scenes.forEach((scene, i) => {
    const where = `scene ${i + 1} (${scene.type})`;
    const sentence = (s: Sentence, part: "narration" | "items", j: number) => {
      const at = { scene: i, part, index: j };
      const here = `${where} ${part === "narration" ? "sentence" : "item"} ${j + 1}`;
      if (!s.text.trim()) add(`${here}: empty`, at);
      if (countWords(s.text) > 28) add(`${here}: longer than 28 words`, at);
      if (s.refs.length === 0) add(`${here}: no refs. Cite what it is based on.`, at);
      const cited: string[] = [];
      for (const r of s.refs) {
        const t = texts.get(r);
        if (t !== undefined) cited.push(t);
        else
          add(`${here}: unknown ref "${r}"${SOURCES.includes(r) ? " (this PR has none)" : ""}`, at);
      }
      const wrong =
        scene.type === "test"
          ? checkInstruction(s.text, all)
          : checkFacts(s.text, cited.join("\n"), all);
      for (const f of wrong) add(`${here}: ${f}`, at);
      if (part === "narration")
        for (const u of unspeakable(s.text))
          add(`${here}: a voice can't read \`${u}\`. Name the code instead.`, at);
    };

    if (scene.narration.length === 0) add(`${where}: no narration`, { scene: i });
    if (scene.narration.length > 3) add(`${where}: more than 3 narration sentences`);
    if (countWords(scene.title) > 7) add(`${where}: title is longer than 6 words`);
    if (countWords(scene.subtitle) > 10) add(`${where}: subtitle is longer than 8 words`);
    for (const part of ["title", "subtitle"] as const)
      for (const f of checkFacts(scene[part], all, all))
        add(`${where} ${part}: ${f}`, { scene: i, part });
    scene.narration.forEach((s, j) => {
      sentence(s, "narration", j);
    });
    scene.items.forEach((s, j) => {
      sentence(s, "items", j);
    });

    if (scene.type === "code") checkCode(scene, shown, where, i, add);
    else if (scene.type === "diagram") checkDiagram(scene, all, where, i, add);
    if ((scene.type === "risks" || scene.type === "test") && scene.items.length === 0)
      add(`${where}: list at least one item`);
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

function checkDiagram(scene: Scene, all: string, where: string, i: number, add: Add) {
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
    return scene.narration.length ? [scene] : [];
  });
  const pruned = { ...script, scenes };
  // Too long: the overview and diagram are the scenes a reviewer misses least.
  for (const type of ["diagram", "overview"] as const)
    if (narrationWords(pruned) > MAX_WORDS)
      pruned.scenes = pruned.scenes.filter((s) => s.type !== type);
  return scenes.some((s) => s.type === "code") && scenes[0]?.type === "intro" ? pruned : undefined;
}
