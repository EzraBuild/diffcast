/**
 * Measures how understandable the voice is: Whisper listens to each line, and what it
 * writes is compared with what the voice was asked to say. 0% means every word was heard.
 *
 *   node scripts/voice-check.ts [script.json ...] [--raw]
 *
 * --raw skips the pronunciation rules, to see what they change.
 */
import { readFile } from "node:fs/promises";
import { pipeline } from "@huggingface/transformers";
import { Script } from "../src/script/schema.ts";
import { Kokoro } from "../src/tts/kokoro.ts";
import { speakable } from "../src/tts/speakable.ts";
import { sampleScript } from "../test/fixtures/sample.ts";

const raw = process.argv.includes("--raw");
const files = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const scripts = files.length
  ? await Promise.all(files.map(async (f) => Script.parse(JSON.parse(await readFile(f, "utf8")))))
  : [sampleScript()];
const lines = scripts.flatMap((s) => s.scenes.flatMap((x) => x.narration.map((n) => n.text)));

const SMALL = "zero one two three four five six seven eight nine ten".split(" ");
/** Letters and digits only, so "check login" and `checkLogin` count as the same. */
const key = (s: string) =>
  s
    .toLowerCase()
    .replace(/\b\d+\b/g, (n) => SMALL[Number(n)] ?? n)
    .replace(/[^\p{L}\p{N}]/gu, "");

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (cur[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    prev = cur;
  }
  return prev[b.length] ?? 0;
}

function to16k(samples: Float32Array, rate: number): Float32Array {
  const out = new Float32Array(Math.floor((samples.length * 16_000) / rate));
  for (let i = 0; i < out.length; i++) {
    const x = (i * rate) / 16_000;
    const k = Math.floor(x);
    const a = samples[k] ?? 0;
    out[i] = a + ((samples[k + 1] ?? a) - a) * (x - k);
  }
  return out;
}

const voice = await Kokoro.load(process.env.DIFFCAST_VOICE || "af_heart");
const listen = await pipeline("automatic-speech-recognition", "Xenova/whisper-small.en", {
  dtype: "q8",
});
let wrong = 0;
let total = 0;
const bad: Array<[number, string, string, string]> = [];
for (const line of lines) {
  const said = raw ? line.replaceAll("`", "") : speakable(line);
  const audio = await voice.speak(said);
  const res = await listen(to16k(audio.samples, audio.sampleRate));
  const heard = (Array.isArray(res) ? res[0]?.text : res.text) ?? "";
  const want = key(said);
  const d = distance(want, key(heard));
  wrong += d;
  total += want.length;
  if (d / want.length > 0.1) bad.push([d / want.length, line, said, heard.trim()]);
}
bad.sort((a, b) => b[0] - a[0]);
for (const [rate, line, said, heard] of bad)
  console.log(
    `${Math.round(rate * 100)}%\n  caption: ${line}\n  said:    ${said}\n  heard:   ${heard}`,
  );
const share = wrong / total;
console.log(
  `${raw ? "without" : "with"} rules: ${((wrong / total) * 100).toFixed(1)}% of characters differ over ${lines.length} lines; ${bad.length} lines above 10%`,
);

// With the rules on, the voice must stay clear. Without them it is only a comparison.
if (!raw && share > 0.03) {
  console.error("The voice is harder to understand than it should be (limit 3%).");
  process.exitCode = 1;
}
