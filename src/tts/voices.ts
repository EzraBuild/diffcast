import type { Inputs } from "../action/inputs.ts";
import { ElevenLabs } from "./elevenlabs.ts";
import { Kokoro } from "./kokoro.ts";
import type { Speaker } from "./narrate.ts";

export type VoiceLoader = () => Promise<Speaker>;

/** The voices to try, in order: the paid one if it is set up, then the free local one. */
export function voicesFor(
  inputs: Pick<Inputs, "voice" | "elevenlabsApiKey" | "elevenlabsVoice">,
  log?: (line: string) => void,
): VoiceLoader[] {
  const { voice, elevenlabsApiKey: key, elevenlabsVoice: paid } = inputs;
  const free = () => Kokoro.load(voice);
  return key || paid ? [async () => new ElevenLabs(key, paid, log), free] : [free];
}
