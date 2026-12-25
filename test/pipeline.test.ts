import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { formatContext } from "../src/context/format.ts";
import {
  chaptersOf,
  ffmetadata,
  makeVideo,
  previewCuts,
  type VideoResult,
} from "../src/pipeline.ts";
import {
  encodeGif,
  FrameEncoder,
  ffmpegPath,
  muxSegments,
  runFfmpeg,
} from "../src/render/ffmpeg.ts";
import { renderThreads, splitFrames } from "../src/render/parallel.ts";
import { withPreview } from "../src/render/story.ts";
import { buildTimeline, estimateSpeech } from "../src/render/timeline.ts";
import type { Script } from "../src/script/schema.ts";
import type { Speaker } from "../src/tts/narrate.ts";
import { sampleContext, sampleScript } from "./fixtures/sample.ts";

const ctx = sampleContext();
const shown = formatContext(ctx);
/** What FFmpeg reports about a file: streams, length and chapters. */
const probe = (file: string) =>
  spawnSync(ffmpegPath(), ["-hide_banner", "-i", file]).stderr.toString();

/** Three scenes with half-second lines, so a real render stays quick. */
function shortScript(): Script {
  const s = sampleScript();
  return { ...s, scenes: [s.scenes[0], s.scenes[2], s.scenes[5]].flatMap((x) => x ?? []) };
}
const beep: Speaker = {
  speak: async () => ({
    sampleRate: 24_000,
    samples: Float32Array.from({ length: 12_000 }, (_, i) => Math.sin(i / 9) * 0.4),
  }),
};

let dir = "";
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "diffcast-"));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe("makeVideo", () => {
  let res: VideoResult;

  it("makes a 1080p video with sound and chapters, and a GIF", async () => {
    res = await makeVideo({
      ctx,
      shown,
      script: shortScript(),
      outDir: join(dir, "a"),
      voices: [async () => beep],
    });
    const info = probe(res.videoPath);
    expect(info).toMatch(/Video: h264.*yuv420p\(tv, bt709.*1920x1080.*30 fps/);
    expect(info).toMatch(/Audio: aac.*48000 Hz/);
    expect(info.match(/Chapter #/g)).toHaveLength(3);
    expect(info).toContain("title           : A sliding window");
    const [, m = "0", s = "0"] = /Duration: 00:(\d\d):([\d.]+)/.exec(info) ?? [];
    expect(Number(m) * 60 + Number(s)).toBeCloseTo(res.duration, 0);
    expect(res.silent).toBeUndefined();
    expect(res.videoBytes).toBeLessThan(25e6);
    expect(probe(res.gifPath)).toMatch(/Video: gif.*800x450/);
    expect(res.gifBytes).toBeLessThan(10e6);
  }, 120_000);

  it("still makes a captioned video when the voice cannot load", async () => {
    const s = shortScript();
    const quiet = await makeVideo({
      ctx,
      shown,
      script: { ...s, scenes: s.scenes.slice(0, 2) },
      outDir: join(dir, "b"),
      voices: [
        async () => {
          throw new Error("model download failed");
        },
      ],
    });
    expect(quiet.silent).toBe("model download failed");
    expect(quiet.voiceChanged).toBeUndefined();
    expect(probe(quiet.videoPath)).not.toContain("Audio:");
    expect(quiet.duration).toBeGreaterThan(5);
  }, 120_000);

  it("lets the next voice read everything when the first one fails half way", async () => {
    let said = 0;
    const flaky: Speaker = {
      speak: async (text) => {
        if (++said === 2) throw new Error("out of credits");
        return beep.speak(text);
      },
    };
    const s = shortScript();
    const script = { ...s, scenes: s.scenes.slice(0, 1) };
    let read = 0;
    const second: Speaker = {
      speak: (text) => {
        read++;
        return beep.speak(text);
      },
    };
    const res = await makeVideo({
      ctx,
      shown,
      script,
      outDir: join(dir, "c"),
      voices: [async () => flaky, async () => second],
    });
    expect(res.voiceChanged).toBe("out of credits");
    expect(res.silent).toBeUndefined();
    expect(read).toBe(script.scenes.flatMap((x) => x.narration).length);
    expect(probe(res.videoPath)).toContain("Audio:");
  }, 120_000);
});

describe("chaptersOf", () => {
  it("gives each chapter what the voice says, the added preview scene included", () => {
    const shots = { route: "/login", after: Buffer.from("png") };
    const story = withPreview(sampleScript(), shots);
    const chapters = chaptersOf(buildTimeline(story, estimateSpeech(story)));
    expect(chapters.map((c) => c.said)).toEqual(
      story.scenes.map((s) => s.narration.map((n) => n.text).join(" ")),
    );
    expect(chapters.map((c) => c.said)).toContain(
      "Here is the `/login` page in the preview deployment.",
    );
  });
});

describe("previewCuts", () => {
  it("shows the headline, code and risks in about 6 seconds", () => {
    const script = sampleScript();
    const t = buildTimeline(script, estimateSpeech(script));
    const cuts = previewCuts(t);
    expect(cuts).toHaveLength(3);
    const total = cuts.reduce((n, [a, b]) => n + b - a, 0);
    expect(total).toBeGreaterThan(5);
    expect(total).toBeLessThan(6.5);
    for (const [a, b] of cuts) expect(a >= 0 && b <= t.duration && a < b).toBe(true);
  });
});

describe("ffmetadata", () => {
  it("escapes characters that mean something in the format", () => {
    const text = ffmetadata([{ title: "a=b; #1", subtitle: "", start: 0 }], 2);
    expect(text).toContain(String.raw`title=a\=b\; \#1`);
    expect(text).toContain("END=2000");
  });
});

describe("muxSegments", () => {
  it("joins pieces given by relative paths, as a run in the workspace gives them", async () => {
    const rel = join("out", `test-mux-${process.pid}`);
    await mkdir(rel, { recursive: true });
    try {
      const pieces = [join(rel, "a b.mp4"), join(rel, "it's.mp4")];
      for (const outPath of pieces) {
        const enc = new FrameEncoder({ width: 64, height: 64, fps: 30, outPath });
        for (let i = 0; i < 15; i++) await enc.write(Buffer.alloc(64 * 64 * 4, 200));
        await enc.finish();
      }
      const outPath = join(rel, "joined.mp4");
      await muxSegments({ segments: pieces, outPath });
      const [, s = "0"] = /Duration: 00:00:([\d.]+)/.exec(probe(outPath)) ?? [];
      expect(Number(s)).toBeCloseTo(1, 1);
    } finally {
      await rm(rel, { recursive: true, force: true });
    }
  }, 60_000);
});

describe("FFmpeg errors", () => {
  it("reports what FFmpeg said instead of crashing on a broken pipe", async () => {
    const outPath = join(dir, "missing-folder", "x.mp4");
    const enc = new FrameEncoder({ width: 64, height: 64, fps: 30, outPath });
    const write = async () => {
      for (let i = 0; i < 500; i++) await enc.write(Buffer.alloc(64 * 64 * 4));
      await enc.finish();
    };
    await expect(write()).rejects.toThrow(/FFmpeg stopped.*missing-folder/s);
  });

  it("says when FFmpeg itself is missing", async () => {
    process.env.DIFFCAST_FFMPEG = join(dir, "no-such-ffmpeg");
    try {
      await expect(runFfmpeg(["-version"])).rejects.toThrow(/Could not start FFmpeg/);
    } finally {
      delete process.env.DIFFCAST_FFMPEG;
    }
  });

  it("refuses to make an empty GIF", () => {
    expect(() => encodeGif("a.mp4", "b.gif", [])).toThrow(/at least one cut/);
  });
});

describe("splitFrames and renderThreads", () => {
  it("splits frames into stretches that cover each frame once", () => {
    expect(splitFrames(10, 3)).toEqual([
      [0, 3],
      [3, 7],
      [7, 10],
    ]);
    expect(splitFrames(2, 4)).toEqual([
      [0, 1],
      [1, 2],
    ]);
    const sizes = splitFrames(1613, 2).map(([a, b]) => b - a);
    expect(sizes.reduce((x, y) => x + y)).toBe(1613);
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
  });

  it("follows DIFFCAST_RENDER_THREADS, and uses at most 2 by default", () => {
    process.env.DIFFCAST_RENDER_THREADS = "5";
    expect(renderThreads()).toBe(5);
    delete process.env.DIFFCAST_RENDER_THREADS;
    expect(renderThreads()).toBeLessThanOrEqual(2);
  });
});
