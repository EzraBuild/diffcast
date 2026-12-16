import type { PromptContext } from "../context/format.ts";
import type { PullRequestContext } from "../context/types.ts";
import type { Script, Sentence } from "./schema.ts";

export const MIN_WORDS = 60;
export const MAX_WORDS = 150;
const SOURCE_REFS = ["pr", "issue", "commits", "ci"] as const;

const words = (s: string) => s.replace(/`/g, "").split(/\s+/).filter(Boolean).length;

/** Text behind each ref, used to check that quoted identifiers and numbers really appear. */
export function refTexts(ctx: PullRequestContext, shown: PromptContext): Map<string, string> {
  const m = new Map<string, string>();
  m.set("pr", `${ctx.title}\n${ctx.body}`);
  if (ctx.linkedIssue) m.set("issue", `${ctx.linkedIssue.title}\n${ctx.linkedIssue.body}`);
  if (ctx.commits.length) m.set("commits", ctx.commits.join("\n"));
  if (ctx.ci)
    m.set(
      "ci",
      `${ctx.ci.passed} passed ${ctx.ci.failed} failed ${ctx.ci.pending} pending ${ctx.ci.failedNames.join(" ")}`,
    );
  for (const [id, s] of shown.shown) {
    const { before = [], after = [] } = s.hunk.around ?? {};
    const code = [...before, ...s.rows.map((r) => r.text), ...after].join("\n");
    m.set(id, `${s.hunk.file}\n${s.hunk.header}\n${code}`);
  }
  return m;
}

function checkSentence(
  where: string,
  s: Sentence,
  texts: Map<string, string>,
  all: string,
  errors: string[],
) {
  if (!s.text.trim()) errors.push(`${where}: empty sentence`);
  if (words(s.text) > 30) errors.push(`${where}: sentence is longer than 30 words`);
  if (s.refs.length === 0)
    errors.push(`${where}: no refs. Every sentence must cite what it is based on.`);
  const cited: string[] = [];
  for (const r of s.refs) {
    const t = texts.get(r);
    if (t === undefined) {
      const hint = SOURCE_REFS.includes(r as never)
        ? " (that source does not exist for this PR)"
        : "";
      errors.push(`${where}: unknown ref "${r}"${hint}`);
    } else cited.push(t);
  }
  const citedText = cited.join("\n");
  for (const m of s.text.matchAll(/`([^`]+)`/g)) {
    const ident = m[1]?.trim() ?? "";
    if (ident && !citedText.includes(ident)) {
      const elsewhere = all.includes(ident)
        ? " It appears elsewhere: cite that hunk."
        : " It does not appear in the PR.";
      errors.push(`${where}: \`${ident}\` is not in the cited refs.${elsewhere}`);
    }
  }
  const plain = s.text.replace(/`[^`]*`/g, " ");
  for (const m of plain.matchAll(/\b\d+(?:\.\d+)?\b/g)) {
    const n = m[0];
    if (!new RegExp(`(^|[^0-9.])${n.replace(".", "\\.")}([^0-9]|$)`).test(citedText)) {
      errors.push(`${where}: the number ${n} is not in the cited refs`);
    }
  }
}

/** Checks a script against the PR. Returns problems in words the model can fix. */
export function validateScript(
  script: Script,
  ctx: PullRequestContext,
  shown: PromptContext,
): string[] {
  const errors: string[] = [];
  const texts = refTexts(ctx, shown);
  const all = shown.corpus;
  const scenes = script.scenes;
  if (scenes.length < 3 || scenes.length > 7)
    errors.push(`script: ${scenes.length} scenes; use 3 to 7`);
  if (scenes[0]?.type !== "intro") errors.push("script: the first scene must be the intro");
  for (const t of ["intro", "overview", "diagram", "risks", "test"] as const) {
    if (scenes.filter((s) => s.type === t).length > 1)
      errors.push(`script: more than one ${t} scene`);
  }
  if (!scenes.some((s) => s.type === "code") && shown.shown.size > 0)
    errors.push("script: no code scene; show at least one hunk");
  const total = scenes.reduce((n, s) => n + s.narration.reduce((m, x) => m + words(x.text), 0), 0);
  if (total > MAX_WORDS)
    errors.push(`script: narration is ${total} words; the limit is ${MAX_WORDS} (60 seconds)`);
  if (total < MIN_WORDS)
    errors.push(`script: narration is ${total} words; use at least ${MIN_WORDS}`);
  if (words(script.summary) > 60) errors.push("script: summary is longer than 60 words");

  scenes.forEach((scene, i) => {
    const where = `scene ${i + 1} (${scene.type})`;
    if (scene.narration.length === 0) errors.push(`${where}: no narration`);
    if (scene.narration.length > 3) errors.push(`${where}: more than 3 narration sentences`);
    if (words(scene.title) > 6) errors.push(`${where}: title is longer than 6 words`);
    if (words(scene.subtitle) > 8) errors.push(`${where}: subtitle is longer than 8 words`);
    scene.narration.forEach((s, j) => {
      checkSentence(`${where} sentence ${j + 1}`, s, texts, all, errors);
    });
    scene.items.forEach((s, j) => {
      checkSentence(`${where} item ${j + 1}`, s, texts, all, errors);
    });

    if (scene.type === "code") {
      const sh = shown.shown.get(scene.hunk);
      if (!sh) {
        errors.push(`${where}: hunk "${scene.hunk}" is not one of the hunks shown`);
      } else {
        if (scene.focus.length < 1 || scene.focus.length > 3)
          errors.push(`${where}: use 1 to 3 focus ranges`);
        for (const f of scene.focus) {
          if (f.from < 1 || f.to > sh.rows.length || f.from > f.to)
            errors.push(
              `${where}: focus ${f.from}-${f.to} is outside rows 1-${sh.rows.length} of ${scene.hunk}`,
            );
        }
        if (!scene.narration.some((s) => s.refs.includes(scene.hunk)))
          errors.push(`${where}: narration must cite ${scene.hunk}, the hunk on screen`);
      }
    } else if (scene.hunk || scene.focus.length) {
      errors.push(`${where}: only code scenes have a hunk and focus`);
    }
    if ((scene.type === "risks" || scene.type === "test") && scene.items.length === 0)
      errors.push(`${where}: list at least one item`);
    if (scene.type === "diagram") {
      const ids = new Set(scene.nodes.map((n) => n.id));
      if (scene.nodes.length < 2 || scene.nodes.length > 6)
        errors.push(`${where}: use 2 to 6 nodes`);
      for (const e of scene.edges)
        if (!ids.has(e.from) || !ids.has(e.to))
          errors.push(`${where}: edge ${e.from}->${e.to} uses an unknown node`);
    } else if (scene.nodes.length || scene.edges.length) {
      errors.push(`${where}: only diagram scenes have nodes and edges`);
    }
  });
  return errors;
}
