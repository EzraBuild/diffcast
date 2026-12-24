import { createCanvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { formatContext } from "../src/context/format.ts";
import type { FileChange, HunkLine } from "../src/context/types.ts";
import { dedent, focusCamera, overviewCamera, renderCodePanel } from "../src/render/code-panel.ts";
import { createFilm } from "../src/render/film.ts";
import { registerFonts } from "../src/render/fonts.ts";
import { focusTimes } from "../src/render/scenes/code.ts";
import { fitLabel, layoutBoxes, route } from "../src/render/scenes/diagram.ts";
import { statCells } from "../src/render/scenes/intro.ts";
import { buildTree } from "../src/render/scenes/overview.ts";
import { sourceLabel } from "../src/render/scenes/types.ts";
import { clampLines, fitPath, layoutRich, phrase, plainText } from "../src/render/text.ts";
import { PALETTES, VIDEO } from "../src/render/theme.ts";
import { buildTimeline, estimateSpeech, LEAD, PAUSE, TAIL } from "../src/render/timeline.ts";
import type { Scene } from "../src/script/schema.ts";
import { validateScript } from "../src/script/validate.ts";
import { sampleContext, sampleScript } from "./fixtures/sample.ts";

registerFonts();
const ctx2d = createCanvas(10, 10).getContext("2d");
const style = { size: 40, color: "#fff" };
const words = (lines: ReturnType<typeof layoutRich>) =>
  lines.map((l) => l.segments.map((s) => s.text).join(" "));

describe("text", () => {
  it("drops emoji and shortcodes but keeps real text", () => {
    expect(plainText("🚀 Ship it :tada: now 👩‍💻")).toBe("Ship it now");
    expect(plainText("fix: a::b and 10:30")).toBe("fix: a::b and 10:30");
  });

  it("writes phrases as sentences without touching names", () => {
    expect(phrase("kept in memory")).toBe("Kept in memory.");
    expect(phrase("checkLogin runs first")).toBe("checkLogin runs first.");
    expect(phrase("tea.go and others")).toBe("tea.go and others.");
    expect(phrase("Done!")).toBe("Done!");
    expect(phrase("/pricing")).toBe("/pricing");
    expect(phrase("")).toBe("");
  });

  it("wraps inside the width and keeps punctuation attached to names", () => {
    const lines = layoutRich(ctx2d, "Call `checkLogin`, then go on to the next step.", 420, style);
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(l.width).toBeLessThanOrEqual(420);
    const [call, comma] = lines[0]?.segments.slice(1) ?? [];
    expect(comma?.text).toBe(",");
    expect(call?.code).toBe(true);
  });

  it("breaks a word longer than the line", () => {
    const lines = layoutRich(ctx2d, "x".repeat(120), 300, style);
    expect(lines.length).toBeGreaterThan(3);
    expect(words(lines).join("")).toBe("x".repeat(120));
  });

  it("marks cut text with an ellipsis", () => {
    const lines = clampLines(layoutRich(ctx2d, "one two three four five six", 160, style), 2);
    expect(lines).toHaveLength(2);
    expect(words(lines)[1]).toMatch(/…$/);
  });

  it("shortens paths from the left", () => {
    const p = fitPath(ctx2d, "packages/vite/src/node/plugins/oxc.ts", 260);
    expect(p).toMatch(/^…\/.*oxc\.ts$/);
  });
});

describe("palettes", () => {
  const lum = (hex: string) => {
    const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
      const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [hi = 0, lo = 0] = [lum(a), lum(b)].toSorted((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  it("keeps all text at WCAG AA contrast (4.5:1)", () => {
    for (const [name, p] of Object.entries(PALETTES))
      for (const key of ["fg", "muted", "dim", "accent", "addFg", "delFg"] as const)
        for (const bg of ["bg", "panel"] as const)
          expect(contrast(p[key], p[bg]), `${name} ${key} on ${bg}`).toBeGreaterThanOrEqual(4.5);
  });
});

describe("timeline", () => {
  it("places captions back to back with pauses, and scenes end to end", () => {
    const script = sampleScript();
    const spoken = script.scenes.map((s) => s.narration.map(() => 2));
    const t = buildTimeline(script, spoken);
    const [first, second] = t.scenes;
    expect(first?.captions).toMatchObject([
      { start: LEAD, end: LEAD + 2 },
      { start: LEAD + 2 + PAUSE, end: LEAD + 4 + PAUSE },
    ]);
    expect(first?.duration).toBeCloseTo(LEAD + 4 + PAUSE + TAIL);
    expect(second?.start).toBeCloseTo(first?.duration ?? 0);
    expect(t.duration).toBeCloseTo(t.scenes.reduce((n, s) => n + s.duration, 0));
  });
});

describe("reading time", () => {
  it("keeps lists on screen long enough to read, even when little is said", () => {
    const script = sampleScript();
    const spoken = script.scenes.map((s) => s.narration.map(() => 1));
    const test = buildTimeline(script, spoken).scenes.at(-1);
    const words = test?.scene.items.flatMap((i) => i.text.split(" ")).length ?? 0;
    expect(words).toBeGreaterThan(15);
    expect(test?.duration).toBeCloseTo(1 + words / 5);
  });
});

const row = (text: string, i: number): HunkLine => ({ kind: "add", text, newNo: i + 1 });

describe("code panel", () => {
  it("removes shared indentation and expands tabs", () => {
    const rows = ["\t\tif x {", "", "\t\t\treturn", "\t\t}"].map(row);
    expect(dedent(rows).map((r) => r.text)).toEqual(["if x {", "", "  return", "}"]);
  });

  it("keeps the focused rows inside the view at any size", () => {
    const view = { x: 0, y: 0, w: 1598, h: 587 };
    const rows = Array.from({ length: 70 }, (_, i) => row(`const v${i} = ${i};`, i));
    const panel = renderCodePanel(
      rows,
      rows.map(() => []),
      view.w,
      PALETTES.dark,
    );
    for (const [from, to] of [
      [0, 0],
      [10, 14],
      [60, 69],
      [5, 24],
    ] as const) {
      const cam = focusCamera(panel, view, from, to);
      expect((to - from + 1) * 34 * cam.zoom).toBeLessThanOrEqual(view.h + 1);
      expect(cam.zoom).toBeLessThanOrEqual(1.5);
    }
    expect(overviewCamera(panel, view).zoom).toBeGreaterThan(0.7);
  });

  it("measures wide characters, so the next word is not drawn over them", () => {
    const view = { x: 0, y: 0, w: 1598, h: 587 };
    const ascii = "fail('abcdefghijklm')";
    const cjk = "fail('用户名不能为空，请重新输入')";
    const panel = renderCodePanel(
      [row(ascii, 0), row(cjk, 1)],
      [[{ text: ascii, color: "#fff" }], [{ text: cjk, color: "#fff" }]],
      view.w,
      PALETTES.dark,
    );
    // Same number of characters, but not the same width. How wide depends on the fonts
    // installed (Linux runners may have no Chinese font), so compare with what the
    // machine measures rather than a fixed number.
    expect(cjk.length).toBe(ascii.length);
    ctx2d.font = '400 22px "Geist Mono"';
    const gap = ctx2d.measureText(cjk).width - ctx2d.measureText(ascii).width;
    expect(Math.abs(gap)).toBeGreaterThan(5);
    expect((panel.widths[1] ?? 0) - (panel.widths[0] ?? 0)).toBeCloseTo(gap, 0);
  });

  it("makes room for line numbers of five digits or more", () => {
    const view = { x: 0, y: 0, w: 1598, h: 587 };
    const at = (n: number) => ({ kind: "ctx" as const, text: "x", oldNo: n, newNo: n });
    const small = renderCodePanel(
      [at(42)],
      [[{ text: "x", color: "#fff" }]],
      view.w,
      PALETTES.dark,
    );
    const big = renderCodePanel(
      [at(123456)],
      [[{ text: "x", color: "#fff" }]],
      view.w,
      PALETTES.dark,
    );
    expect(big.widths[0] ?? 0).toBeGreaterThan(small.widths[0] ?? 0);
  });

  it("zooms out for long lines instead of cutting them", () => {
    const view = { x: 0, y: 0, w: 1598, h: 587 };
    const panel = renderCodePanel([row("x".repeat(120), 0)], [[]], view.w, PALETTES.dark);
    const cam = focusCamera(panel, view, 0, 0);
    expect((panel.widths[0] ?? 0) * cam.zoom).toBeLessThanOrEqual(view.w);
  });

  it("moves the camera as each sentence starts", () => {
    const script = sampleScript();
    const timed = buildTimeline(script, estimateSpeech(script)).scenes[2];
    if (!timed) throw new Error("no scene");
    const times = focusTimes(timed);
    expect(times).toHaveLength(2);
    expect(times[1]).toBeCloseTo((timed.captions[1]?.start ?? 0) - 0.15);
    const one = {
      ...timed,
      scene: { ...timed.scene, focus: [1, 2, 3].map((n) => ({ from: n, to: n })) },
    };
    expect(focusTimes(one).every((t) => t < timed.duration)).toBe(true);
  });
});

describe("statCells", () => {
  it("shows both colours whenever both happened, and scales slowly", () => {
    expect(statCells(5000, 1)).toContain("del");
    expect(statCells(1, 5000)).toContain("add");
    expect(statCells(3, 0)).not.toContain("del");
    expect(statCells(0, 0)).toEqual([]);
    expect(statCells(99999, 99999)).toHaveLength(40);
  });
});

const file = (path: string, additions = 1): FileChange => ({
  path,
  additions,
  deletions: 0,
  status: "modified",
  language: "text",
  kind: "source",
  hunks: [],
});

describe("buildTree", () => {
  it("lists each folder once", () => {
    const rows = buildTree(
      [file("a/b/c.ts"), file("a/x.ts"), file("a/z.ts"), file("r.ts")],
      new Set(),
    );
    expect(rows.map((r) => r.name)).toEqual(["r.ts", "a/", "x.ts", "z.ts", "a/b/", "c.ts"]);
  });

  it("keeps mentioned files when there are too many, and counts the rest", () => {
    const files = Array.from({ length: 60 }, (_, i) => file(`src/f${i}.ts`, 100 + i));
    const rows = buildTree([...files, file("src/tiny.ts")], new Set(["src/tiny.ts"]));
    expect(rows.length).toBeLessThanOrEqual(14);
    expect(rows.some((r) => r.name === "tiny.ts")).toBe(true);
    const shownFiles = rows.filter((r) => r.kind === "file").length;
    expect(rows.at(-1)?.name).toBe(`${61 - shownFiles} more files`);
  });
});

describe("diagram", () => {
  const nodes = ["a", "b", "c", "d"].map((id) => ({ id, label: id }));
  const edges = [
    { from: "a", to: "b", label: "" },
    { from: "b", to: "a", label: "" },
    { from: "a", to: "c", label: "" },
    { from: "b", to: "d", label: "" },
    { from: "d", to: "a", label: "" },
  ];
  const boxes = layoutBoxes(nodes, edges);

  it("puts boxes inside the content area without overlaps", () => {
    for (const b of boxes) {
      expect(b.x).toBeGreaterThanOrEqual(160);
      expect(b.x + b.w).toBeLessThanOrEqual(1761);
    }
    const hit = boxes.some((a, i) =>
      boxes
        .slice(i + 1)
        .some((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h),
    );
    expect(hit).toBe(false);
  });

  it("never draws an arrow through a box", () => {
    for (const e of edges) {
      const [a, b] = [e.from, e.to].map((id) => boxes.find((x) => x.id === id));
      if (!a || !b) throw new Error("no box");
      const { points } = route(a, b, boxes);
      points.slice(1).forEach((q, i) => {
        const p = points[i] ?? q;
        for (const c of boxes) {
          const inside =
            Math.max(p[0], q[0]) > c.x + 1 &&
            Math.min(p[0], q[0]) < c.x + c.w - 1 &&
            Math.max(p[1], q[1]) > c.y + 1 &&
            Math.min(p[1], q[1]) < c.y + c.h - 1;
          expect(inside, `${e.from}->${e.to} crosses ${c.id}`).toBe(false);
        }
      });
    }
  });

  it("takes an arrow that skips a column over the boxes, not through them", () => {
    const three = ["a", "b", "c"].map((id) => ({ id, label: id }));
    const chain = [
      { from: "a", to: "b", label: "" },
      { from: "b", to: "c", label: "" },
      { from: "a", to: "c", label: "" },
    ];
    const laid = layoutBoxes(three, chain);
    const [a, , c] = laid;
    if (!a || !c) throw new Error("no box");
    const { points, room } = route(a, c, laid);
    const top = Math.min(...laid.map((x) => x.y));
    expect(Math.min(...points.map((q) => q[1]))).toBeLessThan(top);
    expect(room).toBeGreaterThan(300);
  });

  it("fits arrow labels into the room between boxes", () => {
    for (const [text, room] of [
      ["sends the address", 134],
      ["if it is allowed and the user exists in the database", 134],
      ["x", 134],
    ] as const) {
      const { lines, size } = fitLabel(ctx2d, text, room);
      expect(lines.length).toBeLessThanOrEqual(2);
      ctx2d.font = `400 ${size}px "Geist Mono"`;
      for (const l of lines) expect(ctx2d.measureText(l).width, l).toBeLessThanOrEqual(room);
    }
  });

  it("copes with loops and boxes nothing points to", () => {
    const loop = [
      { from: "a", to: "b", label: "" },
      { from: "b", to: "a", label: "" },
    ];
    expect(layoutBoxes(nodes.slice(0, 3), loop)).toHaveLength(3);
  });
});

describe("film", () => {
  const ctx = sampleContext();
  const shown = formatContext(ctx);
  const canvas = createCanvas(VIDEO.width, VIDEO.height);
  const c = canvas.getContext("2d");
  const make = (script = sampleScript(), theme: "dark" | "light" = "dark", pr = ctx) =>
    createFilm({ timeline: buildTimeline(script, estimateSpeech(script)), ctx: pr, shown, theme });

  it("the sample script passes its own accuracy checks", () => {
    expect(validateScript(sampleScript(), ctx, shown).map((p) => p.message)).toEqual([]);
  });

  it("draws every scene in both themes, and frames change over time", async () => {
    for (const theme of ["dark", "light"] as const) {
      const film = await make(sampleScript(), theme);
      let last = "";
      for (let t = 0.2; t < film.duration; t += 2.5) {
        film.draw(c, t);
        const data = canvas.data();
        const sum = `${data.subarray(0, 4).toString("hex")}-${data.reduce((n, v) => (n + v) % 1e9, 0)}`;
        expect(sum).not.toBe(last);
        last = sum;
      }
    }
  }, 60_000);

  it("survives hostile content", async () => {
    const script = sampleScript();
    const first = script.scenes[0] as Scene;
    first.title = "🚀 ".repeat(5) + "Über-lange Überschrift ".repeat(12);
    first.subtitle = "";
    const list = script.scenes[5] as Scene;
    list.items = [{ text: `\`${"veryLongName".repeat(30)}\``, refs: ["h1", "pr"] }];
    const pr = sampleContext({
      repo: `${"o".repeat(39)}/${"r".repeat(100)}`,
      headRef: "b".repeat(200),
      author: "dependabot[bot]",
      additions: 0,
      deletions: 0,
    });
    const film = await make(script, "dark", pr);
    for (let t = 0; t <= film.duration; t += 3) film.draw(c, t);
    film.draw(c, film.duration + 5);
  }, 60_000);

  it("names the source of a claim", () => {
    expect(sourceLabel("h2", shown)).toBe("src/auth/login.ts:2");
    // A removed row's number is from the old file: the label uses the new file's.
    const moved = new Map(shown.shown);
    const old = shown.shown.get("h2");
    if (!old) throw new Error("no hunk");
    moved.set("h2", {
      ...old,
      rows: [
        { kind: "del", text: "a", oldNo: 420 },
        { kind: "add", text: "b", newNo: 501 },
      ],
    });
    expect(sourceLabel("h2", { ...shown, shown: moved })).toBe("src/auth/login.ts:501");
    moved.set("h2", {
      ...old,
      rows: [
        { kind: "ctx", text: "a", oldNo: 419, newNo: 500 },
        { kind: "del", text: "b", oldNo: 420 },
      ],
    });
    expect(sourceLabel("h2", { ...shown, shown: moved })).toBe("src/auth/login.ts:500");
    expect(sourceLabel("pr", shown)).toBe("PR description");
    expect(sourceLabel("h99", shown)).toBeUndefined();
  });
});
