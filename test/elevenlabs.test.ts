import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ElevenLabs } from "../src/tts/elevenlabs.ts";
import { voicesFor, warmFirst } from "../src/tts/voices.ts";

const waits: number[] = [];
vi.mock("node:timers/promises", () => ({
  setTimeout: async (ms: number) => void waits.push(ms),
}));

const KEY = "sk_secret_key_123";
const calls: Array<{ url: string; init: RequestInit }> = [];
let replies: Array<() => Response | Promise<Response>> = [];

const pcm = (...values: number[]) => new Response(new Uint8Array(Int16Array.from(values).buffer));
const error = (status: number) => () =>
  Response.json({ detail: { code: "x", message: "account 42 has 3 credits" } }, { status });

beforeEach(() => {
  calls.length = 0;
  waits.length = 0;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const reply = replies.shift();
    if (!reply) throw new Error("No reply prepared");
    return reply();
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("ElevenLabs", () => {
  it("sends the documented request and reads 24 kHz PCM", async () => {
    replies = [() => pcm(0, 16384, -32768)];
    const said = await new ElevenLabs(KEY, "voice/1").speak("Hello.");
    expect(said.sampleRate).toBe(24_000);
    expect([...said.samples]).toEqual([0, 0.5, -1]);
    expect(calls[0]?.url).toBe(
      "https://api.elevenlabs.io/v1/text-to-speech/voice%2F1?output_format=pcm_24000",
    );
    expect(calls[0]?.init).toMatchObject({
      method: "POST",
      redirect: "error",
      headers: { "xi-api-key": KEY, "content-type": "application/json" },
      body: JSON.stringify({ text: "Hello.", model_id: "eleven_multilingual_v2" }),
    });
  });

  it.each([
    [401, /rejected the API key/],
    [402, /credits or a paid plan/],
    [404, /does not know this voice/],
    [422, /refused the request \(HTTP 422\)/],
  ])("explains HTTP %i once, and keeps account details for the log", async (status, text) => {
    replies = [error(status)];
    const log: string[] = [];
    const failed = await new ElevenLabs(KEY, "v", (l) => log.push(l))
      .speak("Hi.")
      .catch((e: Error) => e.message);
    expect(failed).toMatch(text);
    expect(failed).not.toContain("account 42");
    expect(log.join()).toContain("account 42");
    expect(calls).toHaveLength(1);
  });

  it("waits and tries again when ElevenLabs is busy, then gives up", async () => {
    const voice = new ElevenLabs(KEY, "v");
    replies = [error(429), error(503), () => pcm(1)];
    expect((await voice.speak("Hi.")).samples).toHaveLength(1);
    expect(waits).toEqual([1000, 4000]);

    replies = [error(429), error(429), error(429), () => pcm(1)];
    await expect(voice.speak("Hi.")).rejects.toThrow(/limiting requests/);
    expect(replies).toHaveLength(1);
  });

  it("never quotes the key when the request cannot be made", async () => {
    const log: string[] = [];
    replies = [
      () => {
        throw new TypeError(`Headers.append: "${KEY}" is an invalid header value.`);
      },
    ];
    const failed = await new ElevenLabs(KEY, "v", (l) => log.push(l))
      .speak("Hi.")
      .catch((e: Error) => e.message);
    expect(failed).toBe("could not reach ElevenLabs");
    expect(log.join()).not.toContain(KEY);
  });
});

describe("voicesFor", () => {
  const inputs = { voice: "af_heart", elevenlabsApiKey: "", elevenlabsVoice: "" };

  it("uses only the free voice unless ElevenLabs is set up", () => {
    expect(voicesFor(inputs)).toHaveLength(1);
    expect(voicesFor({ ...inputs, elevenlabsApiKey: KEY, elevenlabsVoice: "v" })).toHaveLength(2);
  });

  it("says which half of the setup is missing, and still has the free voice", async () => {
    const noVoice = voicesFor({ ...inputs, elevenlabsApiKey: KEY });
    expect(noVoice).toHaveLength(2);
    await expect(noVoice[0]?.()).rejects.toThrow("`elevenlabs-voice` is empty");
    const noKey = voicesFor({ ...inputs, elevenlabsVoice: "v" });
    await expect(noKey[0]?.()).rejects.toThrow("`elevenlabs-api-key` is empty");
  });
});

describe("warmFirst", () => {
  it("starts the first voice at once, and the others only when asked", async () => {
    const calls: string[] = [];
    const voice = (name: string) => async () => {
      calls.push(name);
      return { speak: async () => ({ samples: new Float32Array(1), sampleRate: 1 }) };
    };
    const voices = warmFirst([voice("paid"), voice("free")]);
    expect(calls).toEqual(["paid"]);
    await voices[0]?.();
    expect(calls).toEqual(["paid"]);
    await voices[1]?.();
    expect(calls).toEqual(["paid", "free"]);
  });

  it("keeps a failure for when the voice is used", async () => {
    const voices = warmFirst([() => Promise.reject(new Error("no model"))]);
    await expect(voices[0]?.()).rejects.toThrow("no model");
  });
});
