import { describe, expect, it } from "vitest";
import { cacheState, warmNote, warmVoice } from "../src/action/warm.ts";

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

describe("warmNote", () => {
  it("says the next step saves the model on a cache miss on the default branch", () => {
    const n = warmNote(2.3, "/m", { hit: false, defaultBranch: true });
    expect(n.log).toMatch(/next step saves it/);
    expect(n.warn).toBe(false);
  });

  it("says nothing needs saving when the model came from the cache", () => {
    const n = warmNote(1.5, "/m", { hit: true, defaultBranch: true });
    expect(n.log).toMatch(/from the cache.*Nothing new to save/);
    expect(n.log).not.toMatch(/next step saves/);
    expect(n.summary).toMatch(/already cached/);
  });

  it("warns that a run on another branch can't save the cache", () => {
    const n = warmNote(2.3, "/m", { hit: false, defaultBranch: false });
    expect(n.warn).toBe(true);
    expect(n.log).toMatch(/only a run on the default branch can save it/);
  });
});

describe("cacheState", () => {
  it("reads the strings the action passes", () => {
    expect(cacheState({ DIFFCAST_MODEL_CACHED: "true", DIFFCAST_DEFAULT_BRANCH: "false" })).toEqual(
      { hit: true, defaultBranch: false },
    );
    expect(cacheState({ DIFFCAST_MODEL_CACHED: "false", DIFFCAST_DEFAULT_BRANCH: "true" })).toEqual(
      { hit: false, defaultBranch: true },
    );
  });

  it("assumes a miss on the default branch when run outside the action", () => {
    expect(cacheState({})).toEqual({ hit: false, defaultBranch: true });
  });
});
