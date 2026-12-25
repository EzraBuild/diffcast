import type { Inputs } from "../action/inputs.ts";
import { ElevenLabs } from "./elevenlabs.ts";
import { Kokoro } from "./kokoro.ts";
import type { Speaker } from "./narrate.ts";

/** Loads a voice. `paid` voices bill per character, so nothing is spoken on a guess. */
export type VoiceLoader = (() => Promise<Speaker>) & { readonly paid?: boolean };

/**
 * Starts loading the first voice now, so it is ready when the script is. The others load
 * only if it fails. A failure is reported when the voice is used, not here.
 */
export function warmFirst(voices: VoiceLoader[]): VoiceLoader[] {
  const [first, ...rest] = voices;
  if (!first) return voices;
  const loading = first();
  loading.catch(() => {});
  return [() => loading, ...rest];
}

/** The voices to try, in order: the paid one if it is set up, then the free local one. */
export function voicesFor(
  inputs: Pick<Inputs, "voice" | "elevenlabsApiKey" | "elevenlabsVoice">,
  log?: (line: string) => void,
): VoiceLoader[] {
  const { voice, elevenlabsApiKey: key, elevenlabsVoice: paid } = inputs;
  const free = () => Kokoro.load(voice);
  const eleven = Object.assign(async () => new ElevenLabs(key, paid, log), { paid: true });
  return key || paid ? [eleven, free] : [free];
}
