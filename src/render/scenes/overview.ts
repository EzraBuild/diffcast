import type { FileChange } from "../../context/types.ts";
import { clamp01, drawHeadline, easeOut, hairline } from "../frame.ts";
import { drawMono, fitPath } from "../text.ts";
import { LAYOUT as L } from "../theme.ts";
import { statCells } from "./intro.ts";
import type { PrepareScene } from "./types.ts";

export type TreeRow =
  | { kind: "dir"; name: string; depth: number }
  | { kind: "file"; name: string; depth: number; file: FileChange }
  | { kind: "more"; name: string; depth: number };

const dirOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
const changed = (f: FileChange) => f.additions + f.deletions;

/**
 * The changed files as a tree of at most `max` rows. When there are too many, the files
 * the narration mentions stay, then the biggest changes; the rest become one line.
 */
export function buildTree(files: FileChange[], keep: Set<string>, max = 14): TreeRow[] {
  const rank = (f: FileChange) =>
    (keep.has(f.path) ? 1e9 : 0) + (f.skipped ? 0 : 1e6) + Math.min(1e5, changed(f));
  const order = files.toSorted((a, b) => rank(b) - rank(a));
  for (let n = files.length; n > 0; n--) {
    const chosen = order
      .slice(0, n)
      .toSorted(
        (a, b) => dirOf(a.path).localeCompare(dirOf(b.path)) || a.path.localeCompare(b.path),
      );
    const rows: TreeRow[] = [];
    let open = "";
    for (const f of chosen) {
      const dir = dirOf(f.path);
      if (dir !== open && dir) rows.push({ kind: "dir", name: dir, depth: 0 });
      open = dir;
      const name = f.path.slice(dir.length);
      rows.push({ kind: "file", name, depth: dir ? 1 : 0, file: f });
    }
    const hidden = files.length - n;
    if (hidden)
      rows.push({
        kind: "more",
        name: `${hidden} more ${hidden === 1 ? "file" : "files"}`,
        depth: 0,
      });
    if (rows.length <= max) return rows;
  }
  return [];
}

const STATUS = { added: "new", removed: "deleted", renamed: "moved", modified: "" } as const;

export const prepareOverview: PrepareScene = ({ timed, ctx: pr, shown, palette: p }) => {
  const { scene, captions } = timed;
  /** When the voice first mentions each file, from the hunks its sentences cite. */
  const mentioned = new Map<string, number>();
  scene.narration.forEach((s, i) => {
    const at = captions[i]?.start ?? 0;
    const named = pr.files.filter((f) => s.text.includes(f.path.split("/").pop() ?? f.path));
    const cited = s.refs.flatMap((r) => shown.shown.get(r)?.hunk.file ?? []);
    for (const path of [...named.map((f) => f.path), ...cited])
      if (!mentioned.has(path)) mentioned.set(path, at);
  });
  const rows = buildTree(pr.files, new Set(mentioned.keys()));
  const rowH = Math.min(56, L.contentH / Math.max(rows.length, 1));
  const size = Math.min(26, rowH * 0.5);
  const biggest = Math.max(1, ...pr.files.filter((f) => !f.skipped).map(changed));
  const barX = L.x + L.w - 560;

  return (ctx, t) => {
    drawHeadline(ctx, p, scene, { y: L.headlineY, size: 54, minSize: 36 });
    const alpha = ctx.globalAlpha;
    rows.forEach((r, i) => {
      const y = L.contentY + i * rowH + rowH / 2;
      const shownAt = easeOut((t - 0.1 - i * 0.035) / 0.4);
      ctx.globalAlpha = alpha * shownAt;
      if (i > 0)
        hairline(
          ctx,
          p.hairline,
          L.x,
          Math.round(y - rowH / 2),
          L.x + L.w,
          Math.round(y - rowH / 2),
        );
      const x = L.x + 24 + r.depth * 36;
      if (r.kind !== "file") {
        drawMono(ctx, fitPath(ctx, r.name, barX - x - 40, size), x, y, p.dim, { size });
        return;
      }
      const at = mentioned.get(r.file.path);
      const lit = at === undefined ? 0 : clamp01((t - at) / 0.3);
      const quiet = r.file.skipped !== undefined;
      if (lit > 0) {
        ctx.globalAlpha = alpha * shownAt * lit;
        ctx.fillStyle = p.accent;
        ctx.fillRect(L.x, Math.round(y - rowH / 2), 4, Math.round(rowH));
        ctx.globalAlpha = alpha * shownAt;
      }
      const w = drawMono(
        ctx,
        fitPath(ctx, r.name, barX - x - 140, size),
        x,
        y,
        quiet ? p.dim : lit > 0.5 ? p.fg : p.muted,
        {
          size,
          weight: lit > 0.5 ? 500 : 400,
        },
      );
      const tag = quiet ? "skipped" : STATUS[r.file.status];
      if (tag) drawMono(ctx, tag, x + w + 18, y, p.dim, { size: size * 0.72 });
      const { additions: add, deletions: del } = r.file;
      const right = L.x + L.w - 4;
      const dw = drawMono(ctx, `−${del}`, right, y, del ? p.delFg : p.dim, {
        size: size * 0.85,
        align: "right",
      });
      drawMono(ctx, `+${add}`, right - Math.max(dw, 70) - 18, y, add ? p.addFg : p.dim, {
        size: size * 0.85,
        align: "right",
      });
      if (!quiet) {
        const cells = statCells(
          add,
          del,
          Math.max(2, Math.round(18 * Math.sqrt(changed(r.file) / biggest))),
        );
        cells.forEach((c, k) => {
          ctx.fillStyle = c === "add" ? p.addFg : p.delFg;
          ctx.fillRect(barX + k * 16, y - 6, 12, 12);
        });
      }
    });
    ctx.globalAlpha = alpha;
  };
};
