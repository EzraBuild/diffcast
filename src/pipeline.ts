import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { PromptContext } from "./context/format.ts";
import type { PullRequestContext } from "./context/types.ts";
import type { PreviewShots } from "./preview/capture.ts";
import { encodeGif, muxSegments } from "./render/ffmpeg.ts";
import { cjkFont } from "./render/fonts.ts";
import { renderSegments } from "./render/parallel.ts";
import { type Story, withPreview } from "./render/story.ts";
import { phrase } from "./render/text.ts";
import { type ThemeName, VIDEO } from "./render/theme.ts";
import { buildTimeline, estimateSpeech, type Timeline } from "./render/timeline.ts";
import type { Script } from "./script/schema.ts";
import { Kokoro } from "./tts/kokoro.ts";
import { mixTrack, type Narration, narrate } from "./tts/narrate.ts";
import type { VoiceLoader } from "./tts/voices.ts";
import { writeWav } from "./tts/wav.ts";

export interface Chapter {
  title: string;
  subtitle: string;
  /** Seconds from the start of the video. */
  start: number;
  /** What the voice says in this chapter, for the transcript. */
  said?: string;
}

export interface VideoResult {
  videoPath: string;
  gifPath: string;
  videoBytes: number;
  gifBytes: number;
  duration: number;
  chapters: Chapter[];
  /** Set when the video has no voice, with the reason. */
  silent?: string;
  /** Set when the first voice failed and another one read the script, with the reason. */
  voiceChanged?: string;
  /** Set when some characters may show as boxes, with the reason. */
  fontProblem?: string;
  /** Seconds spent in each step. */
  timings: Record<string, number>;
}

export interface VideoInput {
  ctx: PullRequestContext;
  shown: PromptContext;
  script: Script;
  outDir: string;
  /**
   * Voices to try in order, the free local one by default. Each reads the whole script, so
   * a video never mixes two.
   */
  voices?: VoiceLoader[];
  theme?: ThemeName;
  /** Screenshots for a before/after scene. */
  preview?: PreviewShots | undefined;
  log?: (line: string) => void;
}

export const chaptersOf = (timeline: Timeline): Chapter[] =>
  timeline.scenes.map((s) => ({
    title: phrase(s.scene.title).replace(/\.$/, "") || s.scene.type,
    subtitle: s.scene.subtitle,
    start: s.start,
    said: s.scene.narration.map((n) => n.text).join(" "),
  }));

/**
 * The seconds shown in the GIF: the headline, the first code scene as it zooms in, and
 * the risks. A preview of the story, about 6 seconds long.
 */
export function previewCuts(timeline: Timeline): Array<[number, number]> {
  const find = (type: string) => timeline.scenes.find((s) => s.scene.type === type);
  const cuts: Array<[number, number]> = [];
  const take = (start: number, length: number) => {
    const end = Math.min(timeline.duration, start + length);
    if (end - start > 0.3) cuts.push([start, end]);
  };
  take(0, 1.5);
  const code = find("code");
  if (code) take(code.start + 0.4, Math.min(3.2, code.duration - 0.6));
  const risks = find("risks");
  if (risks) take(risks.start + 1, 1.3);
  return cuts;
}

/** Everything the video may draw as text, to find characters Geist lacks. */
export function videoTexts(script: Story, ctx: PullRequestContext, shown: PromptContext): string[] {
  const rows = [...shown.shown.values()].flatMap((h) => h.rows.map((r) => r.text));
  const pr = [ctx.title, ctx.author, ctx.headRef, ctx.baseRef];
  return [JSON.stringify(script), ...pr, ...ctx.files.map((f) => f.path), ...rows];
}

/** Speaks the script, draws every frame, and writes the MP4 and its GIF preview. */
export async function makeVideo(input: VideoInput): Promise<VideoResult> {
  const { ctx, shown, outDir, theme, preview, log = () => {} } = input;
  const script = withPreview(input.script, preview);
  const voices = input.voices ?? [() => Kokoro.load()];
  const timings: Record<string, number> = {};
  const timed = async <T>(name: string, run: () => Promise<T>): Promise<T> => {
    const t0 = performance.now();
    const result = await run();
    timings[name] = Number(((performance.now() - t0) / 1000).toFixed(1));
    log(`${name}: ${timings[name]} s`);
    return result;
  };
  await mkdir(outDir, { recursive: true });

  // A video with captions and no voice is still useful, so a speech failure is not fatal.
  let narration: Narration | undefined;
  const failures: string[] = [];
  for (const load of voices) {
    try {
      const speaker = await timed("load voice", load);
      narration = await timed("speak", () => narrate(script, speaker));
      break;
    } catch (err) {
      failures.push(err instanceof Error ? err.message : String(err));
      log(`Voice failed: ${failures.at(-1)}`);
    }
  }

  const timeline = buildTimeline(script, narration?.seconds ?? estimateSpeech(script));
  const chapters = chaptersOf(timeline);
  let audioPath: string | undefined;
  if (narration) {
    audioPath = join(outDir, "narration.wav");
    await writeWav(audioPath, mixTrack(narration, timeline), narration.sampleRate);
  }

  const glyphs = await cjkFont(videoTexts(script, ctx, shown), log);
  const videoPath = join(outDir, "diffcast.mp4");
  await timed("render", async () => {
    const chapterFile = join(outDir, "chapters.txt");
    await writeFile(chapterFile, ffmetadata(chapters, timeline.duration));
    const frames = Math.ceil(timeline.duration * VIDEO.fps);
    const film = { timeline, ctx, shown, theme, preview, fonts: glyphs.paths };
    const segments = await renderSegments(film, frames, outDir);
    await muxSegments({ segments, audioPath, chapterFile, outPath: videoPath });
    await Promise.all(segments.map((s) => rm(s, { force: true })));
  });
  const gifPath = join(outDir, "diffcast.gif");
  await timed("gif", () => encodeGif(videoPath, gifPath, previewCuts(timeline)));

  const result: VideoResult = {
    videoPath,
    gifPath,
    videoBytes: (await stat(videoPath)).size,
    gifBytes: (await stat(gifPath)).size,
    duration: timeline.duration,
    chapters,
    timings,
  };
  if (failures.length) result[narration ? "voiceChanged" : "silent"] = failures.join("; ");
  if (glyphs.problem) result.fontProblem = glyphs.problem;
  return result;
}

/** Chapter marks in FFmpeg's metadata format, so players can jump between scenes. */
export function ffmetadata(chapters: Chapter[], duration: number): string {
  const quote = (s: string) => s.replace(/([=;#\\\n])/g, "\\$1");
  const lines = [";FFMETADATA1"];
  chapters.forEach((c, i) => {
    const end = chapters[i + 1]?.start ?? duration;
    lines.push("[CHAPTER]", "TIMEBASE=1/1000", `START=${Math.round(c.start * 1000)}`);
    lines.push(`END=${Math.round(end * 1000)}`, `title=${quote(c.title)}`);
  });
  return `${lines.join("\n")}\n`;
}
