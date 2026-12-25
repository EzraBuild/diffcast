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
