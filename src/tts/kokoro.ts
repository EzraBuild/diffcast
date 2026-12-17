import { homedir } from "node:os";
import { join } from "node:path";
import { env } from "@huggingface/transformers";
import { KokoroTTS } from "kokoro-js";

export const KOKORO_MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";

export interface Speech {
  samples: Float32Array;
  sampleRate: number;
}

type KokoroVoice = NonNullable<NonNullable<Parameters<KokoroTTS["generate"]>[1]>["voice"]>;

/** Where models are kept between runs. CI caches this folder. */
export function modelCacheDir(): string {
  return process.env.DIFFCAST_MODEL_CACHE ?? join(homedir(), ".cache", "diffcast", "models");
}

/** Local, free text-to-speech with Kokoro-82M (Apache-2.0) on the CPU. */
export class Kokoro {
  private readonly tts: KokoroTTS;
  private readonly voice: KokoroVoice;

  private constructor(tts: KokoroTTS, voice: KokoroVoice) {
    this.tts = tts;
    this.voice = voice;
  }

  static async load(voice = "af_heart"): Promise<Kokoro> {
    env.cacheDir = modelCacheDir();
    // Full precision: on a CPU it is 2.7 times faster than the quantised model.
    const tts = await KokoroTTS.from_pretrained(KOKORO_MODEL, { dtype: "fp32", device: "cpu" });
    const known = Object.keys(tts.voices);
    if (!known.includes(voice))
      throw new Error(`Unknown voice "${voice}". Use one of: ${known.join(", ")}`);
    return new Kokoro(tts, voice as KokoroVoice);
  }

  async speak(text: string): Promise<Speech> {
    const audio = await this.tts.generate(text, { voice: this.voice });
    return { samples: audio.audio, sampleRate: audio.sampling_rate };
  }
}
