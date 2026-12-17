/**
 * Turns caption text into text for the voice. Captions keep the exact names; only the
 * audio uses this.
 *
 * Kokoro already reads camelCase, snake_case, flags and acronyms well. We measured it with
 * scripts/voice-check.ts, and spelling words out phonetically made it worse ("rej-ex" came
 * out as "red jacks"). So this only covers what it gets wrong. Measure before adding a rule.
 */

const WORDS = new Map([
  // Heard as "SDDAR".
  ["stderr", "standard error"],
  ["stdin", "standard in"],
  ["stdout", "standard out"],
  // Heard as "rejects".
  ["regex", "regular expression"],
  ["regexes", "regular expressions"],
]);

const sayWords = (s: string) =>
  s.replace(/(?<![a-z])(?:std(?:in|out|err)|regex(?:es)?)(?![a-z])/gi, (w) => {
    return WORDS.get(w.toLowerCase()) ?? w;
  });

/** Says what was in backticks: names without the symbols around them. */
export function sayCode(code: string): string {
  let s = code.trim().replace(/\(\)/g, "");
  // Only the file name of a path. The video shows where the file is.
  if (/^[\w@.~/-]+\/[\w.-]+\.\w+$/.test(s)) s = s.slice(s.lastIndexOf("/") + 1);
  s = s.replace(/={1,3}/g, " equals ").replace(/[^\p{L}\p{N}\s'_./-]/gu, " ");
  return sayWords(s).replace(/\s+/g, " ").trim();
}

const sayPlain = (text: string) =>
  sayWords(text)
    .replace(/\s*(?:->|→|=>)\s*/g, " to ")
    .replace(/(\d)\+(?=\s|[.,;]|$)/g, "$1 and up")
    .replace(/(\d)\s?MiB\b/g, "$1 megabytes")
    .replace(/(\d)\s?GiB\b/g, "$1 gigabytes")
    .replace(/[{}[\]<>|*_~\\]/g, " ");

export function speakable(text: string): string {
  return text
    .split("`")
    .map((part, i) => (i % 2 === 1 ? sayCode(part) : sayPlain(part)))
    .join("")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?])(?=\s|$)/g, "$1")
    .trim();
}
