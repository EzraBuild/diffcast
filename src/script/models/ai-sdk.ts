import { type AnthropicLanguageModelOptions, createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import {
  APICallError,
  type LanguageModel,
  type ModelMessage,
  NoObjectGeneratedError,
  Output,
  RetryError,
  streamText,
} from "ai";
import { Script } from "../schema.ts";
import { ModelError, type ModelRequest, type ModelResult, type ScriptModel } from "./types.ts";

type ProviderOptions = NonNullable<Parameters<typeof streamText>[0]["providerOptions"]>;

/** Room for the scene list (about 2K tokens) plus thinking, which counts toward the limit. */
const MAX_OUTPUT_TOKENS = 16_000;
const TIMEOUT_MS = 120_000;

/** Calls Claude or Gemini through the Vercel AI SDK. */
export class AiSdkModel implements ScriptModel {
  readonly name: string;
  private readonly model: LanguageModel;
  private readonly provider: string;
  private readonly options: ProviderOptions;
  private readonly timeoutMs: number;

  constructor(
    name: string,
    provider: string,
    model: LanguageModel,
    options: ProviderOptions = {},
    timeoutMs = TIMEOUT_MS,
  ) {
    this.name = name;
    this.provider = provider;
    this.model = model;
    this.options = options;
    this.timeoutMs = timeoutMs;
  }

  async generate(req: ModelRequest, onPartial?: (draft: unknown) => void): Promise<ModelResult> {
    const messages: ModelMessage[] = [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: req.context,
            // The repair turn repeats this part, so Anthropic can read it from cache.
            providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
          },
          { type: "text", text: req.task },
        ],
      },
    ];
    if (req.previous) {
      messages.push(
        { role: "assistant", content: JSON.stringify(req.previous.output) },
        { role: "user", content: req.previous.feedback },
      );
    }
    // Streamed, so the voice can start on finished sentences while the rest is written.
    // An API error (bad key, rate limit, overload after the retries) reaches only onError;
    // the result then rejects with a generic NoOutputGeneratedError, so explain this one.
    let failure: unknown;
    try {
      const res = streamText({
        model: this.model,
        instructions: req.system,
        messages,
        output: Output.object({ schema: Script }),
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        timeout: this.timeoutMs,
        providerOptions: this.options,
        onError: ({ error }) => {
          failure ??= error;
        },
      });
      for await (const draft of res.partialOutputStream) onPartial?.(draft);
      const object = await res.output;
      const [finishReason, usage] = await Promise.all([res.finishReason, res.usage]);
      if (finishReason === "content-filter") throw refused(this.provider);
      return {
        object,
        usage: {
          inputTokens: usage.inputTokens ?? 0,
          outputTokens: usage.outputTokens ?? 0,
          cachedTokens: usage.inputTokenDetails?.cacheReadTokens ?? 0,
        },
      };
    } catch (err) {
      if (failure !== undefined) throw explain(failure, this.provider, this.name);
      if (NoObjectGeneratedError.isInstance(err)) {
        if (err.finishReason === "content-filter") throw refused(this.provider);
        if (err.finishReason === "length")
          throw new ModelError(`${this.name} ran out of room before finishing the script.`);
        // Wrong shape: hand back what it wrote so the repair turn can fix it.
        return {
          object: parseJson(err.text),
          usage: {
            inputTokens: err.usage?.inputTokens ?? 0,
            outputTokens: err.usage?.outputTokens ?? 0,
            cachedTokens: 0,
          },
        };
      }
      throw explain(err, this.provider, this.name);
    }
  }
}

function parseJson(text: string | undefined): unknown {
  try {
    return JSON.parse(text ?? "");
  } catch {
    return text ?? null;
  }
}

const refused = (provider: string) =>
  new ModelError(
    `${provider} declined to describe this pull request (safety filter). Security-related code can trigger this.`,
  );

/** Turns an API failure into something the user can act on. */
export function explain(err: unknown, provider: string, model: string): Error {
  if (err instanceof ModelError) return err;
  const cause = RetryError.isInstance(err) ? err.lastError : err;
  if (cause instanceof Error && (cause.name === "TimeoutError" || cause.name === "AbortError"))
    return new ModelError(`${model} did not answer within ${TIMEOUT_MS / 1000} seconds.`);
  if (APICallError.isInstance(cause)) {
    const s = cause.statusCode;
    if (s === 401 || s === 403)
      return new ModelError(`${provider} rejected the API key (HTTP ${s}). Check the secret.`);
    if (s === 404)
      return new ModelError(`${provider} has no model "${model}". Check the \`model\` input.`);
    if (s === 429)
      return new ModelError(
        `${provider} rate limit or quota reached (HTTP 429). Comment the command again later.`,
      );
    if (s !== undefined && s >= 500)
      return new ModelError(`${provider} is having problems (HTTP ${s}). Try again later.`);
    return new ModelError(
      `${provider} refused the request${s ? ` (HTTP ${s})` : ""}: ${cause.message}`,
    );
  }
  return cause instanceof Error ? cause : new Error(String(cause));
}

export function anthropicModel(model: string, apiKey: string): AiSdkModel {
  const anthropic = {
    // Newer models run safety classifiers that can decline security fixes. With the
    // default fallback the API retries on another Claude model within the same call.
    ...(/^claude-(opus-5|sonnet-5-5|fable)/.test(model) ? { fallbacks: "default" as const } : {}),
    ...(model.startsWith("claude-opus-5-5") ? { effort: "medium" as const } : {}),
  } satisfies AnthropicLanguageModelOptions;
  return new AiSdkModel(model, "Anthropic", createAnthropic({ apiKey })(model), { anthropic });
}

export function googleModel(model: string, apiKey: string): AiSdkModel {
  return new AiSdkModel(model, "Google", createGoogle({ apiKey })(model));
}
