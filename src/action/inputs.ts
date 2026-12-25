export type Provider = "anthropic" | "google" | "claude-cli";
export type Storage = "ref" | "artifact";
export type Theme = "dark" | "light";

export interface Inputs {
  githubToken: string;
  provider: Provider;
  model: string;
  /** Models to switch to, in order, when `model` is overloaded, rate limited or too slow. */
  fallbackModels: string[];
  anthropicApiKey: string;
  googleApiKey: string;
  voice: string;
  /** With a voice ID, ElevenLabs reads the narration instead of Kokoro. */
  elevenlabsApiKey: string;
  elevenlabsVoice: string;
  theme: Theme;
  /** Show the changed page when the PR has a preview deployment. */
  preview: boolean;
  storage: Storage;
  uploadToken: string;
  label: string;
  command: string;
  requireLabel: boolean;
  failOnError: boolean;
  /** Testing and demos: render this script file instead of asking a model. */
  scriptFile: string;
}

export const DEFAULT_MODELS: Record<Provider, string> = {
  anthropic: "claude-opus-5-5",
  google: "gemini-3.8-flash",
  "claude-cli": "claude-opus-5-5",
};

/**
 * Gemini's fallback is a different model family, so an overload of one rarely hits both:
 * on 2026-12-25 gemini-3.8-flash took 100 s for a one-line answer while
 * gemini-3.5-flash-lite (stable, no shutdown date) answered in 1 s. Claude has none: its
 * API already retries refusals on another model, and overloads are rare.
 */
export const DEFAULT_FALLBACKS: Record<Provider, string[]> = {
  anthropic: [],
  google: ["gemini-3.5-flash-lite"],
  "claude-cli": [],
};

/** "a, b" -> ["a", "b"]; "none" -> []; empty -> the provider's default. Never the model itself. */
function fallbacks(value: string, provider: Provider, model: string): string[] {
  const list = value
    ? value.toLowerCase() === "none"
      ? []
      : value.split(/[\s,]+/).filter(Boolean)
    : DEFAULT_FALLBACKS[provider];
  return [...new Set(list)].filter((m) => m !== model);
}

export class InputError extends Error {}

const bool = (v: string | undefined, d: boolean) =>
  v === undefined || v.trim() === "" ? d : /^(true|yes|1|on)$/i.test(v.trim());

/** Reads the Action inputs from DIFFCAST_* environment variables (set in action.yml). */
export function readInputs(env: NodeJS.ProcessEnv = process.env): Inputs {
  const get = (k: string) => (env[`DIFFCAST_${k}`] ?? "").trim();
  const anthropicApiKey = get("ANTHROPIC_API_KEY") || (env.ANTHROPIC_API_KEY ?? "").trim();
  const googleApiKey = get("GOOGLE_API_KEY") || (env.GOOGLE_GENERATIVE_AI_API_KEY ?? "").trim();
  const scriptFile = get("SCRIPT_FILE");

  let provider = get("PROVIDER") as Provider | "";
  if (!provider) provider = anthropicApiKey ? "anthropic" : googleApiKey ? "google" : "anthropic";
  if (!["anthropic", "google", "claude-cli"].includes(provider))
    throw new InputError(`provider must be anthropic or google, not "${provider}"`);

  const storage = (get("STORAGE") || "ref") as Storage;
  if (!["ref", "artifact"].includes(storage))
    throw new InputError(`storage must be ref or artifact, not "${storage}"`);

  const theme = (get("THEME") || "dark") as Theme;
  if (!["dark", "light"].includes(theme))
    throw new InputError(`theme must be dark or light, not "${theme}"`);

  const githubToken = get("GITHUB_TOKEN") || (env.GITHUB_TOKEN ?? "").trim();
  if (!githubToken) throw new InputError("github-token is empty");

  const model = get("MODEL") || DEFAULT_MODELS[provider];
  return {
    githubToken,
    provider,
    model,
    fallbackModels: fallbacks(get("FALLBACK_MODEL"), provider, model),
    anthropicApiKey,
    googleApiKey,
    voice: get("VOICE") || "af_heart",
    elevenlabsApiKey: get("ELEVENLABS_API_KEY") || (env.ELEVENLABS_API_KEY ?? "").trim(),
    elevenlabsVoice: get("ELEVENLABS_VOICE"),
    theme,
    preview: bool(env.DIFFCAST_PREVIEW, true),
    storage,
    uploadToken: get("UPLOAD_TOKEN"),
    label: get("LABEL") || "diffcast",
    command: get("COMMAND") || "/diffcast",
    requireLabel: bool(env.DIFFCAST_REQUIRE_LABEL, true),
    failOnError: bool(env.DIFFCAST_FAIL_ON_ERROR, false),
    scriptFile,
  };
}

/** A key with a space, line break or other unusual character was pasted wrongly. */
const malformed = (key: string) => /[^\x21-\x7e]/.test(key);
const repaste = (what: string) =>
  `The ${what} contains a space, a line break or another character no key has. Copy it again and update the secret.`;

/** The key the chosen provider needs, or a message saying which secret to add or fix. */
export function missingKey(inputs: Inputs): string | undefined {
  // Checked first: a malformed key can end up quoted in an error message.
  if (malformed(inputs.uploadToken)) return repaste("`upload-token`");
  if (inputs.scriptFile || inputs.provider === "claude-cli") return undefined;
  if (inputs.provider === "anthropic" && malformed(inputs.anthropicApiKey))
    return repaste("Anthropic API key");
  if (inputs.provider === "google" && malformed(inputs.googleApiKey))
    return repaste("Google AI key");
  if (inputs.provider === "anthropic" && !inputs.anthropicApiKey)
    return "No Anthropic API key. Add an ANTHROPIC_API_KEY secret and pass it as `anthropic-api-key`, or use Gemini with `google-api-key` (it has a free tier, but Google may use free-tier content to improve its products).";
  if (inputs.provider === "google" && !inputs.googleApiKey)
    return "No Google AI key. Add a GOOGLE_GENERATIVE_AI_API_KEY secret and pass it as `google-api-key`.";
  return undefined;
}
