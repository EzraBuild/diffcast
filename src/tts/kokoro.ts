import { homedir } from "node:os";
import { join } from "node:path";
import type { KokoroTTS } from "kokoro-js";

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

interface Handlers {
  uncaughtException: NodeJS.UncaughtExceptionListener[];
  unhandledRejection: NodeJS.UnhandledRejectionListener[];
}
const handlers = (): Handlers => ({
  uncaughtException: process.listeners("uncaughtException"),
  unhandledRejection: process.listeners("unhandledRejection"),
});

/**
 * Removes the process-wide error handlers added since `before`. Kokoro's phonemizer
 * (eSpeak NG compiled with Emscripten) adds handlers that rethrow, so any unhandled error
 * anywhere in the Action would end it with exit code 7 and hide the real message.
 */
export function dropNewHandlers(before: Handlers): void {
  for (const h of process.listeners("uncaughtException"))
    if (!before.uncaughtException.includes(h)) process.off("uncaughtException", h);
  for (const h of process.listeners("unhandledRejection"))
    if (!before.unhandledRejection.includes(h)) process.off("unhandledRejection", h);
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
    const before = handlers();
    try {
      // Imported here, not at the top: the phonemizer adds its handlers when it is imported.
      const [{ env }, { KokoroTTS }] = await Promise.all([
        import("@huggingface/transformers"),
        import("kokoro-js"),
      ]);
      env.cacheDir = modelCacheDir();
      // Full precision: on a CPU it is 2.7 times faster than the quantised model.
      const tts = await KokoroTTS.from_pretrained(KOKORO_MODEL, { dtype: "fp32", device: "cpu" });
      const known = Object.keys(tts.voices);
      if (!known.includes(voice))
        throw new Error(`Unknown voice "${voice}". Use one of: ${known.join(", ")}`);
      return new Kokoro(tts, voice as KokoroVoice);
    } finally {
      dropNewHandlers(before);
    }
  }

  async speak(text: string): Promise<Speech> {
    const before = handlers();
    try {
      const audio = await this.tts.generate(text, { voice: this.voice });
      return { samples: audio.audio, sampleRate: audio.sampling_rate };
    } finally {
      dropNewHandlers(before);
    }
  }
}
