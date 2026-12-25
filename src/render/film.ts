import type { SKRSContext2D } from "@napi-rs/canvas";
import type { PromptContext } from "../context/format.ts";
import type { PullRequestContext } from "../context/types.ts";
import type { PreviewShots } from "../preview/capture.ts";
import { registerFonts } from "./fonts.ts";
import { easeOut, Frame } from "./frame.ts";
import { prepareCode } from "./scenes/code.ts";
import { prepareDiagram } from "./scenes/diagram.ts";
import { prepareIntro } from "./scenes/intro.ts";
import { prepareList } from "./scenes/list.ts";
import { prepareOverview } from "./scenes/overview.ts";
import type { DrawScene, PrepareScene } from "./scenes/types.ts";
import { prepareUi } from "./scenes/ui.ts";
import type { StoryScene } from "./story.ts";
import { PALETTES, type ThemeName } from "./theme.ts";
import type { Timeline } from "./timeline.ts";

const SCENES: Record<StoryScene["type"], PrepareScene> = {
  intro: prepareIntro,
  overview: prepareOverview,
  code: prepareCode,
  diagram: prepareDiagram,
  ui: prepareUi,
  risks: prepareList,
  test: prepareList,
};

const FADE_IN = 0.35;
const FADE_OUT = 0.2;

export interface Film {
  duration: number;
  /** Draws the moment `time` seconds into the video. Any order of calls works. */
  draw(ctx: SKRSContext2D, time: number): void;
}

export interface FilmInput {
  timeline: Timeline;
  ctx: PullRequestContext;
  shown: PromptContext;
  theme?: ThemeName | undefined;
  /** Needed when the story has a ui scene. */
  preview?: PreviewShots | undefined;
  /** Font files to load first, such as the CJK font. */
  fonts?: string[] | undefined;
}

export async function createFilm({
  timeline,
  ctx: pr,
  shown,
  theme,
  preview,
  fonts,
}: FilmInput): Promise<Film> {
  registerFonts(fonts);
  const palette = PALETTES[theme ?? "dark"];
  const frame = new Frame(palette, timeline, pr);
  const draws: DrawScene[] = [];
  for (const timed of timeline.scenes)
    draws.push(await SCENES[timed.scene.type]({ timed, ctx: pr, shown, palette, preview }));

  return {
    duration: timeline.duration,
    draw(ctx, time) {
      const found = timeline.scenes.findLastIndex((s) => s.start <= time);
      const i = Math.max(0, found);
      const timed = timeline.scenes[i];
      const draw = draws[i];
      if (!timed || !draw) return;
      const t = time - timed.start;
      frame.drawBase(ctx, i, t);
      // The frame stays put and only the content fades, so cuts are calm. The first scene
      // starts fully drawn: its first frame is the thumbnail in many players.
      const fadeIn = i === 0 ? 1 : easeOut(t / FADE_IN);
      const last = i === timeline.scenes.length - 1;
      const fadeOut = last ? 1 : easeOut((timed.duration - t) / FADE_OUT);
      ctx.save();
      ctx.globalAlpha = Math.min(fadeIn, fadeOut);
      draw(ctx, t);
      ctx.restore();
      frame.drawCaption(ctx, timed, t);
    },
  };
}
