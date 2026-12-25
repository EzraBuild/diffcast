import type { Speech } from "./kokoro.ts";
import type { Speaker } from "./narrate.ts";
import { speakable } from "./speakable.ts";
import type { VoiceLoader } from "./voices.ts";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/**
 * The narration sentences of a draft script that the AI has finished writing. While it
 * streams, the last sentence may still be growing; a sentence is finished once the one
 * after it, or the next scene, has started. `done` means the draft is complete.
 */
export function draftSentences(draft: unknown, done: boolean): string[] {
  const scenes = isRecord(draft) ? draft.scenes : undefined;
  if (!Array.isArray(scenes)) return [];
  const out: string[] = [];
  scenes.forEach((scene, i) => {
    const said = isRecord(scene) ? scene.narration : undefined;
    if (!Array.isArray(said)) return;
    said.forEach((s, j) => {
      const finished = done || i < scenes.length - 1 || j < said.length - 1;
      const text = isRecord(s) ? s.text : undefined;
      if (finished && typeof text === "string" && text.trim()) out.push(text);
    });
  });
  return out;
}

/**
 * Speaks the script's sentences while the AI is still writing it, and keeps each clip by
 * its text. The final narration then reuses every sentence that survived the checks.
 *
 * One sentence at a time: the voice already uses every core. Once the final narration
 * starts, nothing new is started early, and its sentences never wait behind early ones
 * that have not begun.
 */
export class EarlySpeech implements Speaker {
  private readonly speaker: Promise<Speaker>;
  private readonly clips = new Map<string, Promise<Speech>>();
  private readonly queue: string[] = [];
  private lane: Promise<unknown> = Promise.resolve();
  private busy = false;
  private closed = false;
  /** Sentences the final narration found already spoken or being spoken, and the total. */
  readonly reuse = { early: 0, asked: 0 };

  /** Starts loading the voice at once. */
  constructor(load: VoiceLoader) {
    this.speaker = load();
    this.speaker.catch(() => {});
  }

  /** The voice for the final narration. Fails the way the wrapped voice fails to load. */
  readonly load: VoiceLoader = () => this.speaker.then(() => this);

  /** Queues the finished sentences of a draft. */
  hint(draft: unknown, done: boolean): void {
    if (this.closed) return;
    for (const text of draftSentences(draft, done).map(speakable)) {
      if (!this.clips.has(text) && !this.queue.includes(text)) this.queue.push(text);
    }
    this.pump();
  }

  /** Stops starting sentences early, for when the script failed. */
  close(): void {
    this.closed = true;
    this.queue.length = 0;
  }

  speak(text: string): Promise<Speech> {
    this.close();
    this.reuse.asked++;
    const have = this.clips.get(text);
    if (have) {
      this.reuse.early++;
      return have;
    }
    return this.run(text);
  }

  private run(text: string): Promise<Speech> {
    const said = this.lane.then(async () => (await this.speaker).speak(text));
    this.lane = said.catch(() => {});
    this.clips.set(text, said);
    return said;
  }

  private pump(): void {
    if (this.busy || this.closed) return;
    const text = this.queue.shift();
    if (text === undefined) return;
    this.busy = true;
    this.run(text)
      // A failed early clip is spoken again if the narration needs it.
      .catch(() => this.clips.delete(text))
      .finally(() => {
        this.busy = false;
        this.pump();
      });
  }
}
