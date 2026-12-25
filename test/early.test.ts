import { describe, expect, it } from "vitest";
import { generateScript } from "../src/script/generate.ts";
import type { ScriptModel } from "../src/script/models/types.ts";
import { draftSentences, EarlySpeech } from "../src/tts/early.ts";
import type { Speech } from "../src/tts/kokoro.ts";
import { narrate, type Speaker } from "../src/tts/narrate.ts";
import { speakable } from "../src/tts/speakable.ts";
import { sampleContext, sampleScript } from "./fixtures/sample.ts";

const said = (text: string) => ({ text, refs: ["h1"] });

describe("draftSentences", () => {
  it("takes only sentences the AI has finished", () => {
    const growing = {
      scenes: [
        { narration: [said("One."), said("Two.")] },
        { narration: [said("Three."), said("Fou")] },
      ],
    };
    expect(draftSentences(growing, false)).toEqual(["One.", "Two.", "Three."]);
    expect(draftSentences(growing, true)).toEqual(["One.", "Two.", "Three.", "Fou"]);
  });

  it("ignores half-built and wrong shapes", () => {
    expect(draftSentences(undefined, true)).toEqual([]);
    expect(draftSentences({ scenes: 3 }, true)).toEqual([]);
    const odd = { scenes: [null, { narration: [{}, said(" "), 7, said("Ok.")] }, {}] };
    expect(draftSentences(odd, false)).toEqual(["Ok."]);
  });
});

/** A voice that records what it says and how many sentences it speaks at once. */
function fakeVoice(fail: (text: string, attempt: number) => boolean = () => false) {
  const log: string[] = [];
  const attempts = new Map<string, number>();
  let active = 0;
  let most = 0;
  const releases: Array<() => void> = [];
  const speaker: Speaker = {
    async speak(text): Promise<Speech> {
      const n = (attempts.get(text) ?? 0) + 1;
      attempts.set(text, n);
      log.push(text);
      active++;
      most = Math.max(most, active);
      await new Promise<void>((ok) => releases.push(ok));
      active--;
      if (fail(text, n)) throw new Error(`voice broke on ${text}`);
      return { samples: new Float32Array(10).fill(log.length / 100), sampleRate: 1000 };
    },
  };
  /** Finishes the sentences being spoken, letting the next ones start. */
  const flush = async (rounds = 1) => {
    for (let i = 0; i < rounds; i++) {
      await new Promise((ok) => setTimeout(ok, 0));
      for (const release of releases.splice(0)) release();
      await new Promise((ok) => setTimeout(ok, 0));
    }
  };
  return { speaker, log, attempts, flush, most: () => most };
}

const draft = (...texts: string[]) => ({ scenes: [{ narration: texts.map(said) }] });

describe("EarlySpeech", () => {
  it("speaks finished sentences one at a time, and the narration reuses them", async () => {
    const v = fakeVoice();
    const early = new EarlySpeech(async () => v.speaker);
    early.hint(draft("One.", "Two.", "Thr"), false);
    early.hint(draft("One.", "Two.", "Three."), true);
    await v.flush(4);
    expect(v.log).toEqual(["One.", "Two.", "Three."]);
    expect(v.most()).toBe(1);

    const voice = await early.load();
    const clip = voice.speak("Two.");
    await expect(clip).resolves.toMatchObject({ sampleRate: 1000 });
    expect(v.log).toHaveLength(3);
    expect(early.reuse).toEqual({ early: 1, asked: 1 });
  });

  it("never makes the narration wait behind sentences it has not started", async () => {
    const v = fakeVoice();
    const early = new EarlySpeech(async () => v.speaker);
    early.hint(draft("A.", "B.", "C.", "D."), true);
    await v.flush(0);
    await new Promise((ok) => setTimeout(ok, 0));
    expect(v.log).toEqual(["A."]);

    // The final script came back different. Only the sentence in progress finishes first.
    const final = early.speak("New.");
    await v.flush(3);
    await final;
    expect(v.log).toEqual(["A.", "New."]);
    expect(early.reuse).toEqual({ early: 0, asked: 1 });
    early.hint(draft("E."), true);
    await v.flush(2);
    expect(v.log).not.toContain("E.");
  });

  it("speaks a sentence again when its early try failed", async () => {
    const v = fakeVoice((text, attempt) => text === "One." && attempt === 1);
    const early = new EarlySpeech(async () => v.speaker);
    early.hint(draft("One."), true);
    await v.flush(2);
    const again = early.speak("One.");
    await v.flush(2);
    await expect(again).resolves.toBeDefined();
    expect(v.attempts.get("One.")).toBe(2);
  });

  it("fails to load the way the voice does", async () => {
    const early = new EarlySpeech(() => Promise.reject(new Error("no model")));
    early.hint(draft("One."), true);
    await expect(early.load()).rejects.toThrow("no model");
  });

  it("stops guessing once closed", async () => {
    const v = fakeVoice();
    const early = new EarlySpeech(async () => v.speaker);
    early.close();
    early.hint(draft("One."), true);
    await v.flush(2);
    expect(v.log).toEqual([]);
  });

  it("gives the same narration as speaking after the script", async () => {
    const script = sampleScript();
    const plain = fakeVoice();
    const early = fakeVoice();
    const speech = new EarlySpeech(async () => early.speaker);
    // Half the script arrives early, the rest only when the narration asks.
    const half = { scenes: script.scenes.slice(0, 2) };
    speech.hint(half, true);
    await early.flush(6);
    const auto = async (v: ReturnType<typeof fakeVoice>, work: Promise<unknown>) => {
      let done = false;
      work.finally(() => {
        done = true;
      });
      while (!done) await v.flush();
    };
    const a = narrate(script, plain.speaker);
    await auto(plain, a);
    const b = narrate(script, await speech.load());
    await auto(early, b);
    expect(early.log).toEqual(plain.log);
    expect((await b).seconds).toEqual((await a).seconds);
    const sentences = script.scenes.flatMap((s) => s.narration).map((s) => speakable(s.text));
    expect(plain.log).toEqual(sentences);
    expect(speech.reuse.early).toBe(half.scenes.flatMap((s) => s.narration).length);
  });
});

describe("generateScript drafts", () => {
  it("passes the growing answer on, and each finished draft", async () => {
    const seen: Array<[number, boolean]> = [];
    const model: ScriptModel = {
      name: "m",
      generate: async (_req, onPartial) => {
        onPartial?.({ scenes: [] });
        onPartial?.({ scenes: [{}] });
        return { object: { nope: 1 }, usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
      },
    };
    await generateScript(model, sampleContext(), {
      maxRepairs: 1,
      onDraft: (d, done) => seen.push([JSON.stringify(d).length, done]),
    }).catch(() => {});
    expect(seen.map(([, done]) => done)).toEqual([false, false, true, false, false, true]);
  });
});
