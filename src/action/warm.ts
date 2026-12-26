import { Kokoro, modelCacheDir } from "../tts/kokoro.ts";
import type { Speaker } from "../tts/narrate.ts";

/**
 * Loads the free voice and says one word, so the model and the voice file are on disk.
 * The action's next step saves them to the cache. Pull request and comment runs then
 * restore them instead of downloading 326 MB.
 */
export async function warmVoice(
  voice: string,
  load: (voice: string) => Promise<Speaker> = (v) => Kokoro.load(v),
): Promise<{ seconds: number; dir: string }> {
  const t0 = performance.now();
  const speaker = await load(voice);
  const said = await speaker.speak("Ready.");
  if (said.samples.length === 0) throw new Error(`The voice "${voice}" returned no audio`);
  return { seconds: Number(((performance.now() - t0) / 1000).toFixed(1)), dir: modelCacheDir() };
}

export interface CacheState {
  /** The restore step found the model. */
  hit: boolean;
  /** The run is on the default branch, the only place the save step runs. */
  defaultBranch: boolean;
}

/** Reads what the action's cache steps passed in, as `true` or `false` strings. */
export function cacheState(env: NodeJS.ProcessEnv = process.env): CacheState {
  return {
    hit: env.DIFFCAST_MODEL_CACHED === "true",
    defaultBranch: env.DIFFCAST_DEFAULT_BRANCH !== "false",
  };
}

/** What a warm run tells the log and the job summary, and whether it is a warning. */
export function warmNote(
  seconds: number,
  dir: string,
  cache: CacheState,
): { log: string; summary: string; warn: boolean } {
  if (cache.hit)
    return {
      log: `Voice model ready in ${seconds} s, from the cache (${dir}). Nothing new to save.`,
      summary: `The voice model was already cached (loaded in ${seconds} s). Nothing to do.`,
      warn: false,
    };
  if (!cache.defaultBranch) {
    const text = `Loaded the voice model in ${seconds} s, but only a run on the default branch can save it to the cache. Run the workflow from the default branch.`;
    return { log: text, summary: text, warn: true };
  }
  return {
    log: `Voice model ready in ${seconds} s (${dir}). The next step saves it to the cache.`,
    summary: `Loaded the voice model in ${seconds} s, for the cache. Videos then skip the 326 MB download.`,
    warn: false,
  };
}
