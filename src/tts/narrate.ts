import type { Timeline } from "../render/timeline.ts";
import type { Script } from "../script/schema.ts";
import type { Speech } from "./kokoro.ts";
import { speakable } from "./speakable.ts";

/** Anything that can say one sentence. */
export interface Speaker {
  speak(text: string): Promise<Speech>;
}

export interface Narration {
  /** One clip per narration sentence, grouped by scene. */
  clips: Float32Array[][];
  sampleRate: number;
  /** Spoken length of each sentence in seconds, for buildTimeline. */
  seconds: number[][];
}

const QUIET = 0.008;
const KEEP = 0.04;

/** Cuts the silence the model leaves at both ends, so captions start with the voice. */
export function trimSilence(samples: Float32Array, rate: number): Float32Array {
  const loud = (v: number) => Math.abs(v) > QUIET;
  const first = samples.findIndex(loud);
  if (first < 0) return samples;
  const last = samples.findLastIndex(loud);
  const pad = Math.round(KEEP * rate);
  return samples.slice(Math.max(0, first - pad), Math.min(samples.length, last + 1 + pad));
}

/** Speaks every narration sentence of the script. */
export async function narrate(script: Script, speaker: Speaker): Promise<Narration> {
  let sampleRate = 0;
  const clips: Float32Array[][] = [];
  for (const scene of script.scenes) {
    const group: Float32Array[] = [];
    for (const s of scene.narration) {
      const said = await speaker.speak(speakable(s.text));
      if (said.samples.length === 0) throw new Error(`The voice returned no audio for "${s.text}"`);
      if (sampleRate && said.sampleRate !== sampleRate) throw new Error("Sample rate changed");
      sampleRate = said.sampleRate;
      group.push(trimSilence(said.samples, sampleRate));
    }
    clips.push(group);
  }
  return { clips, sampleRate, seconds: clips.map((g) => g.map((c) => c.length / sampleRate)) };
}

/** One track for the whole video, with each clip where its caption starts. */
export function mixTrack(narration: Narration, timeline: Timeline): Float32Array {
  const { clips, sampleRate } = narration;
  const track = new Float32Array(Math.ceil(timeline.duration * sampleRate));
  timeline.scenes.forEach((scene, i) => {
    scene.captions.forEach((caption, j) => {
      const clip = clips[i]?.[j];
      const at = Math.round((scene.start + caption.start) * sampleRate);
      if (clip) track.set(clip.subarray(0, Math.max(0, track.length - at)), at);
    });
  });
  return track;
}
