/**
 * Measures how much speaking early saves. A stand-in model streams a real script at a set
 * speed, through the same AI SDK code the Action uses; the real local voice speaks
 * finished sentences meanwhile. Compares the wait after the script is written with
 * speaking the whole script afterwards.
 *
 *   node scripts/early-bench.ts [script.json] [chars per second] [thinking seconds] [out.json]
 *
 * Claude writes about 50 to 80 tokens a second, roughly 175 to 280 characters of JSON.
 */
import { readFile, writeFile } from "node:fs/promises";
import { MockLanguageModelV4 } from "ai/test";
import { AiSdkModel } from "../src/script/models/ai-sdk.ts";
import { Script } from "../src/script/schema.ts";
import { EarlySpeech } from "../src/tts/early.ts";
import { Kokoro } from "../src/tts/kokoro.ts";
import { narrate } from "../src/tts/narrate.ts";

const file = process.argv[2] ?? "test/fixtures/scripts/ripgrep-3627.json";
const rate = Number(process.argv[3] ?? 200);
const think = Number(process.argv[4] ?? 5);
const out = process.argv[5];
const script = Script.parse(JSON.parse(await readFile(file, "utf8")));
const json = JSON.stringify(script);

type Stream = Awaited<ReturnType<InstanceType<typeof MockLanguageModelV4>["doStream"]>>;
type Part = Stream["stream"] extends ReadableStream<infer P> ? P : never;
const usage = {
  inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: undefined },
  outputTokens: { total: 0, text: 0, reasoning: undefined },
};
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Thinks for a while, then writes the JSON at `rate` characters a second. Text arrives by
 * the clock, like bytes in a socket: the voice blocks the main thread while it speaks, and
 * a real model keeps writing meanwhile.
 */
const writer = new MockLanguageModelV4({
  doStream: async () => {
    const stream = new ReadableStream<Part>({
      async start(c) {
        c.enqueue({ type: "stream-start", warnings: [] });
        c.enqueue({ type: "text-start", id: "t" });
        const begin = performance.now() + think * 1000;
        let sent = 0;
        while (sent < json.length) {
          await sleep(20);
          const due = Math.floor(((performance.now() - begin) / 1000) * rate);
          if (due > sent) {
            c.enqueue({ type: "text-delta", id: "t", delta: json.slice(sent, due) });
            sent = Math.min(json.length, due);
          }
        }
        c.enqueue({ type: "text-end", id: "t" });
        c.enqueue({ type: "finish", finishReason: { unified: "stop", raw: undefined }, usage });
        c.close();
      },
    });
    return { stream };
  },
});
const model = new AiSdkModel({ name: "stand-in", model: writer }, "Anthropic");
const request = { system: "", context: "", task: "" };
const seconds = (t0: number) => Number(((performance.now() - t0) / 1000).toFixed(1));

const voice = await Kokoro.load();
// Warm up, so neither run pays for the first call.
await voice.speak("Warming up.");

// After: write the script, then speak it all.
let t0 = performance.now();
await model.generate(request);
const writing = seconds(t0);
t0 = performance.now();
await narrate(script, voice);
const after = seconds(t0);

// Early: speak finished sentences while the script streams in.
const early = new EarlySpeech(async () => voice);
t0 = performance.now();
const draft = await model.generate(request, (d) => early.hint(d, false));
early.hint(draft.object, true);
const writingEarly = seconds(t0);
t0 = performance.now();
await narrate(script, await early.load());
const wait = seconds(t0);

const report = {
  script: file,
  sentences: early.reuse.asked,
  charsPerSecond: rate,
  thinkingSeconds: think,
  writingSeconds: writing,
  writingSecondsWhileSpeaking: writingEarly,
  speakAfterwardsSeconds: after,
  speakLeftAfterWritingSeconds: wait,
  sentencesStartedEarly: early.reuse.early,
  savedSeconds: Number((after - wait - (writingEarly - writing)).toFixed(1)),
};
console.log(JSON.stringify(report, null, 2));
if (out) await writeFile(out, `${JSON.stringify(report, null, 2)}\n`);
