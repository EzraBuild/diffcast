import { setTimeout as sleep } from "node:timers/promises";
import type { Speech } from "./kokoro.ts";
import type { Speaker } from "./narrate.ts";

/** ElevenLabs' steady narration model. A video is about 800 characters. */
const MODEL = "eleven_multilingual_v2";
/** 24 kHz, 16-bit, mono. The 44.1 kHz formats need a more expensive plan. */
const RATE = 24_000;
const TIMEOUT_MS = 30_000;
/** Waits before the second and third try, when ElevenLabs is busy. */
const RETRY_MS = [1000, 4000];

/** Why a request failed, in words that are safe to post on a pull request. */
function explain(status: number): string {
  if (status === 401) return "ElevenLabs rejected the API key";
  if (status === 402)
    return "ElevenLabs says this needs credits or a paid plan (Voice Library voices do)";
  if (status === 403) return "the ElevenLabs key is not allowed to use text to speech";
  if (status === 404) return "ElevenLabs does not know this voice ID";
  if (status === 429) return "ElevenLabs is limiting requests";
  if (status >= 500) return `ElevenLabs is having problems (HTTP ${status})`;
  return `ElevenLabs refused the request (HTTP ${status})`;
}

/** A paid voice, with the user's own key. The narration text goes to ElevenLabs. */
export class ElevenLabs implements Speaker {
  private readonly apiKey: string;
  private readonly url: string;
  private readonly log: (line: string) => void;

  constructor(apiKey: string, voice: string, log: (line: string) => void = () => {}) {
    if (!apiKey) throw new Error("`elevenlabs-voice` is set but `elevenlabs-api-key` is empty");
    // ElevenLabs retires its built-in voices at the end of 2026, so there is no safe default.
    if (!voice) throw new Error("`elevenlabs-api-key` is set but `elevenlabs-voice` is empty");
    this.apiKey = apiKey;
    this.url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=pcm_${RATE}`;
    this.log = log;
  }

  async speak(text: string): Promise<Speech> {
    const bytes = await this.request(text);
    const pcm = new Int16Array(bytes, 0, Math.floor(bytes.byteLength / 2));
    return { samples: Float32Array.from(pcm, (v) => v / 0x8000), sampleRate: RATE };
  }

  private async request(text: string): Promise<ArrayBuffer> {
    for (let attempt = 0; ; attempt++) {
      const { status, body } = await this.post(text);
      if (status === 200) return body;
      // Their message can mention the account, so it stays in the log.
      this.log(`ElevenLabs HTTP ${status}: ${Buffer.from(body).toString().slice(0, 500)}`);
      const wait = RETRY_MS[attempt];
      if (wait === undefined || (status !== 429 && status < 500)) throw new Error(explain(status));
      await sleep(wait);
    }
  }

  private async post(text: string): Promise<{ status: number; body: ArrayBuffer }> {
    try {
      const res = await fetch(this.url, {
        method: "POST",
        headers: { "xi-api-key": this.apiKey, "content-type": "application/json" },
        body: JSON.stringify({ text, model_id: MODEL }),
        // A redirect would carry the key to another host.
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return { status: res.status, body: await res.arrayBuffer() };
    } catch (err) {
      const slow = err instanceof Error && err.name === "TimeoutError";
      // The raw message can quote the key, so only the kind of error is kept.
      const code = err instanceof Error && (err.cause as { code?: string } | undefined)?.code;
      this.log(`ElevenLabs: ${code || (err instanceof Error ? err.name : "unknown error")}`);
      throw new Error(slow ? "ElevenLabs did not answer in time" : "could not reach ElevenLabs");
    }
  }
}
