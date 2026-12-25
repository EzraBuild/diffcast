import { describe, expect, it } from "vitest";
import { warmVoice } from "../src/action/warm.ts";

describe("warmVoice", () => {
  it("loads the chosen voice and says a word, so its files are on disk", async () => {
    const asked: string[] = [];
    const res = await warmVoice("am_adam", async (voice) => {
      asked.push(voice);
      return {
        speak: async (text) => {
          asked.push(text);
          return { samples: new Float32Array(10), sampleRate: 24000 };
        },
      };
    });
    expect(asked).toEqual(["am_adam", "Ready."]);
    expect(res.seconds).toBeGreaterThanOrEqual(0);
    expect(res.dir).toContain("models");
  });

  it("fails when the voice says nothing", async () => {
    const mute = async () => ({
      speak: async () => ({ samples: new Float32Array(0), sampleRate: 24000 }),
    });
    await expect(warmVoice("af_heart", mute)).rejects.toThrow(/no audio/);
  });
});
