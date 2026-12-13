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
