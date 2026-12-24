import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildTimeline, LEAD, PAUSE } from "../src/render/timeline.ts";
import { dropNewHandlers } from "../src/tts/kokoro.ts";
import { mixTrack, narrate, type Speaker, trimSilence } from "../src/tts/narrate.ts";
import { sayCode, speakable } from "../src/tts/speakable.ts";
import { writeWav } from "../src/tts/wav.ts";
import { sampleScript } from "./fixtures/sample.ts";

describe("sayCode", () => {
  it.each([
    // Kokoro reads these well as they are.
    ["checkLogin", "checkLogin"],
    ["threads_from_env", "threads_from_env"],
    ["--threads", "--threads"],
    ["Retry-After", "Retry-After"],
    ["config.command", "config.command"],
    ["429", "429"],
    // These it does not.
    ["checkLogin()", "checkLogin"],
    ["src/auth/login.ts", "login.ts"],
    ["RIPGREP_THREADS=2", "RIPGREP_THREADS equals 2"],
    ["stderr_error", "standard error_error"],
    ["/users/:id", "/users/ id"],
    ["[::1]", "1"],
  ])("says %s as %s", (code, said) => {
    expect(sayCode(code)).toBe(said);
  });
});

describe("speakable", () => {
  it("leaves ordinary sentences alone", () => {
    const s = "Before, failed sign-ins from one address could run forever.";
    expect(speakable(s)).toBe(s);
  });

  it("keeps punctuation next to the word before it", () => {
    expect(speakable("`login.ts` calls it, and `a()` counts.")).toBe(
      "login.ts calls it, and a counts.",
    );
  });

  it("keeps the space before a name that starts with a dot", () => {
    expect(speakable("It reads optional and `.json` forms .")).toBe(
      "It reads optional and .json forms.",
    );
  });

  it("says words the voice gets wrong in full", () => {
    expect(speakable("A regex in `RegexRouter` and `stderr_error`.")).toBe(
      "A regular expression in RegexRouter and standard error_error.",
    );
  });

  it("says sizes, arrows and output streams", () => {
    expect(speakable("On 3.11+ it took 493 MiB -> less, written to stderr.")).toBe(
      "On 3.11 and up it took 493 megabytes to less, written to standard error.",
    );
  });

  it("never passes on symbols a voice would trip over", () => {
    const said = speakable("Set `a?.b ?? {x: [1]}` and `foo<Bar>|null` to **5**.");
    expect(said).not.toMatch(/[`{}[\]<>|?&*=]/);
  });
});

describe("trimSilence", () => {
  it("cuts both ends but leaves a short breath", () => {
    const rate = 1000;
    const clip = new Float32Array(1000);
    clip.fill(0.5, 300, 700);
    expect(trimSilence(clip, rate)).toHaveLength(400 + 2 * 40);
  });
  it("returns silence unchanged", () => {
    expect(trimSilence(new Float32Array(50), 1000)).toHaveLength(50);
  });
});

/** Says each sentence as a constant tone whose level is the sentence's number. */
function toneSpeaker(rate = 1000): Speaker & { said: string[] } {
  const said: string[] = [];
  return {
    said,
    async speak(text) {
      said.push(text);
      const samples = new Float32Array(rate * 2).fill(said.length / 100);
      return { samples, sampleRate: rate };
    },
  };
}

describe("narrate and mixTrack", () => {
  it("speaks every sentence and puts each where its caption starts", async () => {
    const script = sampleScript();
    const speaker = toneSpeaker();
    const n = await narrate(script, speaker);
    expect(speaker.said).toHaveLength(script.scenes.flatMap((s) => s.narration).length);
    expect(speaker.said.join()).not.toContain("`");
    expect(n.seconds[0]).toEqual([2, 2]);

    const t = buildTimeline(script, n.seconds);
    const track = mixTrack(n, t);
    const at = (sec: number) => track[Math.round(sec * 1000)];
    expect(at(LEAD - 0.01)).toBe(0);
    expect(at(LEAD + 0.01)).toBeCloseTo(0.01);
    expect(at(LEAD + 2 + PAUSE / 2)).toBe(0);
    for (const s of t.scenes)
      for (const c of s.captions) {
        expect(at(s.start + c.start - 0.01)).toBe(0);
        expect(at(s.start + c.start + 0.01)).toBeGreaterThan(0);
      }
    expect(track.length).toBe(Math.ceil(t.duration * 1000));
  });

  it("refuses a voice that returns nothing", async () => {
    const mute: Speaker = {
      speak: async () => ({ samples: new Float32Array(0), sampleRate: 1000 }),
    };
    await expect(narrate(sampleScript(), mute)).rejects.toThrow(/no audio/);
  });
});

describe("writeWav", () => {
  it("writes a valid 16-bit mono file and clips loud samples", async () => {
    const dir = await mkdtemp(join(tmpdir(), "diffcast-"));
    const path = join(dir, "a.wav");
    await writeWav(path, Float32Array.from([0, 2, -2]), 24_000);
    const b = await readFile(path);
    await rm(dir, { recursive: true });
    expect(b.toString("latin1", 0, 4)).toBe("RIFF");
    expect(b.readUInt32LE(24)).toBe(24_000);
    expect(b.readUInt32LE(40)).toBe(6);
    expect([b.readInt16LE(44), b.readInt16LE(46), b.readInt16LE(48)]).toEqual([0, 32767, -32768]);
  });
});

describe("dropNewHandlers", () => {
  it("removes process error handlers added since, and keeps the earlier ones", () => {
    const mine = () => {};
    process.on("unhandledRejection", mine);
    const before = {
      uncaughtException: process.listeners("uncaughtException"),
      unhandledRejection: process.listeners("unhandledRejection"),
    };
    const rethrow = (e: unknown) => {
      throw e;
    };
    process.on("unhandledRejection", rethrow);
    process.on("uncaughtException", rethrow);
    dropNewHandlers(before);
    expect(process.listeners("unhandledRejection")).toContain(mine);
    expect(process.listeners("unhandledRejection")).not.toContain(rethrow);
    expect(process.listeners("uncaughtException")).not.toContain(rethrow);
    process.off("unhandledRejection", mine);
  });
});
