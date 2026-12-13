import { homedir } from "node:os";
import { join } from "node:path";
import { env } from "@huggingface/transformers";
import { KokoroTTS } from "kokoro-js";

export const KOKORO_MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";
export type KokoroDtype = "fp32" | "q8";

export interface Speech {
  samples: Float32Array;
  sampleRate: number;
}

/** Where models are cached between runs. CI caches this folder. */
export function modelCacheDir(): string {
  return process.env.DIFFCAST_MODEL_CACHE ?? join(homedir(), ".cache", "diffcast", "models");
}

/** Local, free text-to-speech with Kokoro-82M (Apache-2.0) on the CPU. */
type KokoroVoice = NonNullable<NonNullable<Parameters<KokoroTTS["generate"]>[1]>["voice"]>;

export class Kokoro {
  private readonly tts: KokoroTTS;

  private constructor(tts: KokoroTTS) {
    this.tts = tts;
  }

  static async load(dtype: KokoroDtype = "q8"): Promise<Kokoro> {
    env.cacheDir = modelCacheDir();
    const tts = await KokoroTTS.from_pretrained(KOKORO_MODEL, { dtype, device: "cpu" });
    return new Kokoro(tts);
  }

  async speak(text: string, voice = "af_heart", speed = 1): Promise<Speech> {
    const audio = await this.tts.generate(text, {
      voice: voice as KokoroVoice,
      speed,
    });
    return { samples: audio.audio, sampleRate: audio.sampling_rate };
  }
}
