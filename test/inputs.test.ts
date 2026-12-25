import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { InputError, missingKey, readInputs } from "../src/action/inputs.ts";

const base = { DIFFCAST_GITHUB_TOKEN: "t" };

describe("readInputs", () => {
  it("has safe defaults", () => {
    expect(readInputs(base)).toMatchObject({
      provider: "anthropic",
      storage: "ref",
      label: "diffcast",
      command: "/diffcast",
      requireLabel: true,
      failOnError: false,
    });
  });

  it("picks the provider from the key that is set, Anthropic first", () => {
    expect(readInputs({ ...base, DIFFCAST_GOOGLE_API_KEY: "g" }).provider).toBe("google");
    const both = { ...base, DIFFCAST_GOOGLE_API_KEY: "g", DIFFCAST_ANTHROPIC_API_KEY: "a" };
    expect(readInputs(both).provider).toBe("anthropic");
    expect(readInputs({ ...both, DIFFCAST_PROVIDER: "google" }).provider).toBe("google");
  });

  it("falls back to another Gemini model by default, and to none for Claude", () => {
    const google = { ...base, DIFFCAST_GOOGLE_API_KEY: "g" };
    expect(readInputs(google).fallbackModels).toEqual(["gemini-3.5-flash-lite"]);
    expect(readInputs(base).fallbackModels).toEqual([]);
    const set = (v: string, model = "") =>
      readInputs({ ...google, DIFFCAST_FALLBACK_MODEL: v, DIFFCAST_MODEL: model }).fallbackModels;
    expect(set("none")).toEqual([]);
    expect(set("gemini-3.6-flash, gemini-3.5-flash-lite gemini-3.6-flash")).toEqual([
      "gemini-3.6-flash",
      "gemini-3.5-flash-lite",
    ]);
    // A fallback equal to the model itself would only repeat the failure.
    expect(set("", "gemini-3.5-flash-lite")).toEqual([]);
  });

  it("treats empty strings from action.yml as unset", () => {
    const empty = { ...base, DIFFCAST_STORAGE: "", DIFFCAST_REQUIRE_LABEL: "", DIFFCAST_MODEL: "" };
    const i = readInputs(empty);
    expect(i.storage).toBe("ref");
    expect(i.requireLabel).toBe(true);
    expect(i.model).not.toBe("");
  });

  it("rejects bad values and a missing token", () => {
    expect(() => readInputs({ ...base, DIFFCAST_PROVIDER: "openai" })).toThrow(InputError);
    expect(() => readInputs({ ...base, DIFFCAST_STORAGE: "dropbox" })).toThrow(InputError);
    expect(() => readInputs({})).toThrow(InputError);
  });
});

describe("action.yml", () => {
  it("passes every input the code reads, and no others", () => {
    const manifest = readFileSync("action.yml", "utf8");
    const code = readFileSync("src/action/inputs.ts", "utf8");
    const passed = [...manifest.matchAll(/DIFFCAST_(\w+): \$\{\{ inputs\.([\w-]+) \}\}/g)];
    const read = [...code.matchAll(/(?:get\("|env\.DIFFCAST_)(\w+)/g)].map((m) => m[1]);
    expect(passed.map((m) => m[1]).sort()).toEqual([...new Set(read)].sort());
    for (const [, env = "", input = ""] of passed) {
      expect(input.toUpperCase().replaceAll("-", "_")).toBe(env);
      expect(manifest).toContain(`\n  ${input}:\n`);
    }
  });
});

describe("missingKey", () => {
  it("names the secret to add", () => {
    expect(missingKey(readInputs(base))).toContain("ANTHROPIC_API_KEY");
    expect(missingKey(readInputs({ ...base, DIFFCAST_PROVIDER: "google" }))).toContain("GOOGLE_");
  });

  it("asks for a key that was pasted wrongly, without quoting it", () => {
    for (const key of ["sk-ant-abc\ndef", "sk-ant-abc def", "sk-ant-\u201dabc"]) {
      const msg = missingKey(readInputs({ ...base, DIFFCAST_ANTHROPIC_API_KEY: key })) ?? "";
      expect(msg).toContain("Copy it again");
      expect(msg).not.toContain("abc");
    }
    const google = { ...base, DIFFCAST_PROVIDER: "google", DIFFCAST_GOOGLE_API_KEY: "AIza x" };
    expect(missingKey(readInputs(google))).toContain("Google AI key");
    const upload = { ...base, DIFFCAST_ANTHROPIC_API_KEY: "a", DIFFCAST_UPLOAD_TOKEN: "gho_a\nb" };
    expect(missingKey(readInputs(upload))).toContain("upload-token");
  });

  it("is satisfied by the right key, or by a script file", () => {
    expect(missingKey(readInputs({ ...base, DIFFCAST_ANTHROPIC_API_KEY: "a" }))).toBeUndefined();
    expect(missingKey(readInputs({ ...base, DIFFCAST_SCRIPT_FILE: "s.json" }))).toBeUndefined();
  });
});
