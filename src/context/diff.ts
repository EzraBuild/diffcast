import type { HunkLine } from "./types.ts";

export interface ParsedHunk {
  header: string;
  lines: HunkLine[];
}

const HUNK_RE = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/;

/** Parses the `patch` of one file (as GitHub returns it) into hunks with line numbers. */
export function parsePatch(patch: string): ParsedHunk[] {
  const hunks: ParsedHunk[] = [];
  let current: ParsedHunk | undefined;
  let oldNo = 0;
  let newNo = 0;
  for (const raw of patch.split("\n")) {
    const m = HUNK_RE.exec(raw);
    if (m) {
      oldNo = Number(m[1]);
      newNo = Number(m[2]);
      current = { header: raw, lines: [] };
      hunks.push(current);
      continue;
    }
    if (!current) continue;
    if (raw.startsWith("\\")) continue; // "\ No newline at end of file"
    const sign = raw[0];
    const text = raw.slice(1).replace(/\r$/, "");
    if (sign === "+") current.lines.push({ kind: "add", text, newNo: newNo++ });
    else if (sign === "-") current.lines.push({ kind: "del", text, oldNo: oldNo++ });
    else if (sign === " ")
      current.lines.push({ kind: "ctx", text, oldNo: oldNo++, newNo: newNo++ });
    // A bare empty string is a trailing newline, not a diff line: GitHub writes an
    // empty context line as a single space.
  }
  return hunks;
}

const indentOf = (s: string) => s.length - s.trimStart().length;

/** Row index where the next piece should start: at a block boundary if there is one. */
function splitPoint(lines: HunkLine[], start: number, max: number): number {
  const min = start + Math.floor(max / 3);
  const end = start + max;
  let best = -1;
  let bestIndent = Number.POSITIVE_INFINITY;
  for (let i = end; i > min; i--) {
    const prev = lines[i - 1]?.text.trim() ?? "";
    const line = lines[i]?.text ?? "";
    // A good place is right after a blank line, before the least indented code.
    if (prev !== "" || line.trim() === "") continue;
    const indent = indentOf(line);
    if (indent < bestIndent) {
      best = i;
      bestIndent = indent;
    }
  }
  return best > 0 ? best : end;
}

function headerFor(lines: HunkLine[], section: string): string {
  const olds = lines.flatMap((l) => (l.oldNo === undefined ? [] : [l.oldNo]));
  const news = lines.flatMap((l) => (l.newNo === undefined ? [] : [l.newNo]));
  return `@@ -${olds[0] ?? 0},${olds.length} +${news[0] ?? 0},${news.length} @@${section}`;
}

/**
 * Splits a long hunk into pieces that fit on screen and can be ranked on their own.
 * A new file is one hunk however long it is, so without this only its top would be seen.
 */
export function splitHunk(hunk: ParsedHunk, maxRows = 60): ParsedHunk[] {
  if (hunk.lines.length <= maxRows) return [hunk];
  const section = HUNK_RE.exec(hunk.header)?.[3] ?? "";
  const pieces: ParsedHunk[] = [];
  let start = 0;
  // Git names the function the hunk starts in. Later pieces may be in another one, so
  // only the first keeps the name.
  while (hunk.lines.length - start > maxRows) {
    const next = splitPoint(hunk.lines, start, maxRows);
    const lines = hunk.lines.slice(start, next);
    pieces.push({ header: headerFor(lines, start === 0 ? section : ""), lines });
    start = next;
  }
  const rest = hunk.lines.slice(start);
  pieces.push({ header: headerFor(rest, start === 0 ? section : ""), lines: rest });
  // A piece with no change in it has nothing to say.
  return pieces.filter((p) => p.lines.some((l) => l.kind !== "ctx"));
}
