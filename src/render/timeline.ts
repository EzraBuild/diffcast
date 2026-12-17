import type { Scene, Script } from "../script/schema.ts";
import { countWords } from "../script/validate.ts";

export interface Caption {
  text: string;
  /** Seconds from the start of the scene. */
  start: number;
  end: number;
}

export interface TimedScene {
  scene: Scene;
  /** Seconds from the start of the video. */
  start: number;
  duration: number;
  /** One per narration sentence, in order. */
  captions: Caption[];
}

export interface Timeline {
  scenes: TimedScene[];
  duration: number;
}

/** Silence before the first word, after the last, and between sentences of a scene. */
export const LEAD = 0.45;
export const TAIL = 0.55;
export const PAUSE = 0.28;

/** Reading is faster than listening: items on screen need about this many words a second. */
const READ_WORDS_PER_SECOND = 5;

/** Seconds needed to read a list scene's items, which are shown but not spoken. */
const readingTime = (items: Array<{ text: string }>) =>
  items.length ? 1 + items.reduce((n, i) => n + countWords(i.text), 0) / READ_WORDS_PER_SECOND : 0;

/** Lays scenes end to end from the spoken length of every sentence, in seconds. */
export function buildTimeline(script: Script, spoken: number[][]): Timeline {
  let start = 0;
  const scenes = script.scenes.map((scene, i): TimedScene => {
    let t = LEAD;
    const captions = scene.narration.map((s, j): Caption => {
      const from = t;
      const end = from + (spoken[i]?.[j] ?? 0);
      t = end + PAUSE;
      return { text: s.text, start: from, end };
    });
    const last = captions.at(-1)?.end ?? LEAD;
    const duration = Math.max(last + TAIL, readingTime(scene.items));
    const timed = { scene, start, duration, captions };
    start += timed.duration;
    return timed;
  });
  return { scenes, duration: start };
}

const WORDS_PER_SECOND = 2.6;

/** Estimated timing, for stills and for silent videos when speech is unavailable. */
export const estimateSpeech = (script: Script): number[][] =>
  script.scenes.map((s) =>
    s.narration.map((n) => Math.max(1.2, countWords(n.text) / WORDS_PER_SECOND)),
  );
