import type { PullRequestContext } from "../context/types.ts";
import type { Chapter } from "../pipeline.ts";
import type { Script } from "../script/schema.ts";

export const clock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;

/** Text outside code: no mentions, issue links, autolinks, HTML or Markdown syntax. */
const plain = (s: string) =>
  s
    .replace(/\\/g, "\\\\")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/([[\]|*_~])/g, "\\$1")
    .replace(/@(?=[\w-])/g, "@\u200B")
    .replace(/#(?=\d)/g, "#\u200B")
    .replace(/:\/\//g, ":\u200B//")
    .replace(/\b(www)\./gi, "$1\u200B.");

/**
 * Keeps generated text from pinging people, adding links or breaking the layout. Code in
 * backticks is kept as it is, because GitHub ignores mentions and links inside it. A
 * backtick without a partner is plain text, so it can't switch the escaping off.
 */
export function safeText(s: string): string {
  const parts = s.replace(/\s+/g, " ").trim().split("`");
  const unclosed = parts.length % 2 === 0 ? parts.length - 1 : -1;
  let out = "";
  parts.forEach((part, i) => {
    if (i === unclosed) out += `\\\`${plain(part)}`;
    else if (i % 2 === 1) out += `\`${part}\``;
    else out += plain(part);
  });
  // A leading # or > would make the line a heading or a quote.
  return out.replace(/^([#>+=-])/, "\\$1");
}

/** Any text as inline code, whatever backticks or line breaks it holds. */
export function codeSpan(text: string): string {
  const t = text.replace(/\p{Cc}+/gu, " ");
  const longest = Math.max(0, ...(t.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  const pad = /^[` ]|[` ]$/.test(t) ? " " : "";
  return `${fence}${pad}${t}${pad}${fence}`;
}

export interface Media {
  /** GIF link, when the storage has one. */
  gif?: string;
  /** Link to the MP4. */
  video?: string;
  /** Attachment link that GitHub turns into a player. */
  player?: string;
  /** Page of the workflow run, which holds the artifact. */
  run?: string;
}

export interface BodyInput {
  ctx: PullRequestContext;
  script: Script;
  chapters: Chapter[];
  duration: number;
  videoBytes: number;
  media: Media;
  model: string;
  /** Why a backup model wrote the script, when one did. */
  switched?: string | undefined;
  version: string;
  command: string;
  notes: string[];
  /** What the video describes, so a later push that changes none of it can keep it. */
  fingerprint?: string | undefined;
}

/** Hidden in a finished comment: the fingerprint of what its video describes. */
export const fingerprintMark = (print: string) => `<!-- diffcast:fingerprint=${print} -->`;

/** The fingerprint a comment's video was made for, if it has one. */
export const markedFingerprint = (content: string) =>
  /<!-- diffcast:fingerprint=([0-9a-f]+) -->/.exec(content)?.[1];

/** The finished comment: preview, link, summary, chapters with their transcript. */
export function videoBody(b: BodyInput): string {
  const { media } = b;
  const lines: string[] = [];
  const size = `${clock(b.duration)}, ${megabytes(b.videoBytes)} MP4`;
  const alt = `Preview of the video walkthrough of #${b.ctx.number}`;
  const target = media.video ?? media.run;
  // GitHub shows a player only when the link is alone in its paragraph.
  if (media.player) lines.push(media.player, "");
  else if (media.gif) lines.push(`[![${alt}](${media.gif})](${target ?? media.gif})`, "");
  if (media.player) lines.push(`Video walkthrough (${size})`);
  else if (media.video) lines.push(`**[Open the video](${media.video})** (${size})`);
  else if (media.run)
    lines.push(`**[Get the video from the workflow run](${media.run}#artifacts)** (${size})`);
  lines.push("", safeText(b.script.summary), "");
  const transcript = b.chapters.some((c) => c.said?.trim());
  lines.push(`<details><summary>Chapters${transcript ? " and transcript" : ""}</summary>`, "");
  for (const c of b.chapters) {
    const sub = c.subtitle ? ` ${safeText(c.subtitle)}` : "";
    const said = c.said?.trim() ? `<br>${safeText(c.said)}` : "";
    lines.push(`- \`${clock(c.start)}\` **${safeText(c.title)}**${sub}${said}`);
  }
  lines.push("", "</details>", "");
  const risks = b.script.scenes.find((s) => s.type === "risks")?.items ?? [];
  if (risks.length) {
    lines.push("<details><summary>What to check</summary>", "");
    for (const r of risks) lines.push(`- ${safeText(r.text)}`);
    lines.push("", "</details>", "");
  }
  const foot = [
    `Made for \`${b.ctx.headSha.slice(0, 7)}\` by Diffcast ${b.version} with ${b.model}${b.switched ? `, because ${safeText(b.switched)}` : ""}`,
    `comment \`${b.command}\` to remake it`,
    "AI can be wrong, so check the code",
    ...b.notes,
  ];
  lines.push(`<sub>${foot.join(" · ")}</sub>`);
  if (b.fingerprint) lines.push(fingerprintMark(b.fingerprint));
  return lines.join("\n");
}

const WHY_TEXT: Partial<Record<PullRequestContext["shape"], string>> = {
  "docs-only": "This PR only changes documentation, so there is no video.",
  "lockfile-only": "This PR only changes lockfiles, so there is no video.",
  "binary-only": "This PR only changes binary files, so there is no video.",
  "nothing-to-show":
    "This PR only changes files Diffcast does not show (generated, vendored, binary or too large), so there is no video.",
  empty: "This PR changes no files, so there is no video.",
};

/** The text posted instead of a video when there is no code worth showing, if so. */
export function textOnlyBody(ctx: PullRequestContext): string | undefined {
  const why = WHY_TEXT[ctx.shape];
  if (!why) return undefined;
  const top = ctx.files.toSorted((a, b) => b.additions + b.deletions - a.additions - a.deletions);
  const lines = [why, ""];
  for (const f of top.slice(0, 8))
    lines.push(`- ${codeSpan(f.path)} +${f.additions} −${f.deletions}`);
  if (top.length > 8) lines.push(`- and ${top.length - 8} more`);
  return lines.join("\n");
}

/** What is posted when the script worked but the video did not. */
export function failedVideoBody(script: Script, error: string, run?: string): string {
  const lines = [
    `The video could not be made: ${safeText(error).slice(0, 400)}${run ? ` ([log](${run}))` : ""}`,
    "",
    `Here is the walkthrough as text instead. ${safeText(script.summary)}`,
    "",
  ];
  for (const s of script.scenes) {
    lines.push(`**${safeText(s.title)}**  `);
    lines.push(safeText(s.narration.map((n) => n.text).join(" ")));
    for (const item of s.items) lines.push(`- ${safeText(item.text)}`);
    lines.push("");
  }
  return lines.join("\n").trim();
}
