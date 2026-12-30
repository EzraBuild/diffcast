import { type AnthropicLanguageModelOptions, createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import {
  APICallError,
  type LanguageModel,
  type ModelMessage,
  NoObjectGeneratedError,
  Output,
  RetryError,
  StreamProviderError,
  streamText,
} from "ai";
import { Script } from "../schema.ts";
import { ModelError, type ModelRequest, type ModelResult, type ScriptModel } from "./types.ts";

type ProviderOptions = NonNullable<Parameters<typeof streamText>[0]["providerOptions"]>;

/** Room for the scene list (about 2K tokens) plus thinking, which counts toward the limit. */
const MAX_OUTPUT_TOKENS = 16_000;
const TIMEOUT_MS = 120_000;
/**
 * With a fallback to go to, a model that has written nothing after this long is given up.
 * On 2026-12-25 an overloaded gemini-3.8-flash took 100 s for a one-line answer, while
 * its fallback answered in 1 s.
 */
const FIRST_OUTPUT_MS = 75_000;
/**
 * Waits before asking the last model again after an overload. Gemini can send its overload
 * inside the stream after the answer began, which the AI SDK does not retry. On 2026-12-30,
 * 8 of 19 eval scripts failed that way, and each time the next one was written within 10 s.
 */
const RETRY_DELAYS_MS = [5_000, 10_000, 20_000];

/** A model to try, with its provider options. */
export interface ModelChoice {
  name: string;
  model: LanguageModel;
  options?: ProviderOptions;
}

/** The last error a provider answered with, to explain a time-out or an overload. */
export class LastAnswer {
  status?: number;
  message?: string;

  /** Passed to the provider: notes each error response, and leaves the rest alone. */
  readonly fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const res = await globalThis.fetch(input, init);
    if (!res.ok) {
      this.status = res.status;
      this.message = errorText(
        await res
          .clone()
          .text()
          .catch(() => ""),
      );
    }
    return res;
  };

  /** "HTTP 503: This model is currently experiencing high demand.", if there was one. */
  describe(): string | undefined {
    if (this.status === undefined) return undefined;
    return `HTTP ${this.status}${this.message ? `: ${this.message}` : ""}`;
  }
}

/** The message in a provider's error body, short and on one line. */
function errorText(body: string): string {
  let text = body;
  try {
    const parsed = JSON.parse(body) as { error?: { message?: unknown } };
    if (typeof parsed.error?.message === "string") text = parsed.error.message;
  } catch {}
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > 160 ? `${line.slice(0, 157)}...` : line;
}

/**
 * Calls Claude or Gemini through the Vercel AI SDK. When a model is overloaded, rate
 * limited or too slow, the next one in the list takes over, and stays for the rest of
 * the run.
 */
export class AiSdkModel implements ScriptModel {
  private readonly choices: ModelChoice[];
  private readonly provider: string;
  private readonly timeoutMs: number;
  private readonly firstOutputMs: number;
  private readonly answers: LastAnswer | undefined;
  private readonly retryDelaysMs: number[];
  private at = 0;
  /** Set when a model gave way to the next one, with why. */
  switched: string | undefined;
  readonly retried: string[] = [];

  constructor(
    choices: ModelChoice | ModelChoice[],
    provider: string,
    opts: {
      timeoutMs?: number;
      firstOutputMs?: number;
      retryDelaysMs?: number[];
      answers?: LastAnswer;
    } = {},
  ) {
    this.choices = Array.isArray(choices) ? choices : [choices];
    if (this.choices.length === 0) throw new Error("No model to use");
    this.provider = provider;
    this.timeoutMs = opts.timeoutMs ?? TIMEOUT_MS;
    this.firstOutputMs = opts.firstOutputMs ?? FIRST_OUTPUT_MS;
    this.retryDelaysMs = opts.retryDelaysMs ?? RETRY_DELAYS_MS;
    this.answers = opts.answers;
  }

  /** The model writing now: the first, or the fallback after a switch. */
  get name(): string {
    return this.current.name;
  }

  private get current(): ModelChoice {
    return this.choices[this.at] ?? (this.choices[0] as ModelChoice);
  }

  async generate(req: ModelRequest, onPartial?: (draft: unknown) => void): Promise<ModelResult> {
    let tries = 0;
    for (;;) {
      const last = this.at === this.choices.length - 1;
      try {
        return await this.ask(this.current, last, req, onPartial);
      } catch (caught) {
        if (!(caught instanceof ModelError) || !caught.busy) throw caught;
        let err: ModelError = caught;
        // With no model left to switch to, wait out a short spike, then ask again.
        const wait = this.retryDelaysMs[tries];
        if (last && err.passing && wait !== undefined) {
          tries++;
          this.retried.push(
            `${this.current.name} ${err.busy}, so it was asked again after ${wait / 1000} s`,
          );
          await new Promise((r) => setTimeout(r, wait));
          continue;
        }
        if (last && tries > 0) {
          const s = this.retryDelaysMs.slice(0, tries).map((ms) => ms / 1000);
          const when = s.length > 1 ? `${s.slice(0, -1).join(", ")} and ${s.at(-1)}` : `${s[0]}`;
          err = new ModelError(`${err.message} Asked again after ${when} s.`, err.busy, true);
        }
        // Name every model that was tried, not only the last one's answer.
        if (last && this.switched)
          throw new ModelError(`Every model was busy: ${this.switched}; ${err.message}`, err.busy);
        if (last) throw err;
        const from = this.current.name;
        this.at++;
        const why = `${from} ${err.busy}`;
        this.switched = this.switched ? `${this.switched}; ${why}` : why;
      }
    }
  }

  private async ask(
    choice: ModelChoice,
    last: boolean,
    req: ModelRequest,
    onPartial?: (draft: unknown) => void,
  ): Promise<ModelResult> {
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
    if (this.answers) {
      this.answers.status = undefined;
      this.answers.message = undefined;
    }
    const t0 = performance.now();
    // The time actually waited: a silent model is left before the full time limit.
    const context = () => ({
      provider: this.provider,
      model: choice.name,
      seconds: Math.round((performance.now() - t0) / 1000),
      answers: this.answers,
    });
    // Streamed, so the voice can start on finished sentences while the rest is written.
    // An API error (bad key, rate limit, overload after the retries) reaches only onError;
    // the result then rejects with a generic NoOutputGeneratedError, so explain this one.
    let failure: unknown;
    // With a fallback waiting, a model that has written none of the script is given up.
    // Our own timer, not the SDK's firstChunkMs: Gemini sends something before any text
    // that counts as a first chunk, so an overloaded model kept the full 120 s.
    const stop = new AbortController();
    const silent = last
      ? undefined
      : setTimeout(() => {
          const s = Math.round(this.firstOutputMs / 1000);
          stop.abort(new DOMException(`No script after ${s} s`, "TimeoutError"));
        }, this.firstOutputMs);
    try {
      const res = streamText({
        model: choice.model,
        instructions: req.system,
        messages,
        output: Output.object({ schema: Script }),
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        timeout: this.timeoutMs,
        abortSignal: stop.signal,
        ...(last ? {} : { maxRetries: 1 }),
        ...(choice.options ? { providerOptions: choice.options } : {}),
        onError: ({ error }) => {
          failure ??= error;
        },
      });
      for await (const draft of res.partialOutputStream) {
        clearTimeout(silent);
        onPartial?.(draft);
      }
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
      if (failure !== undefined) throw explain(failure, context());
      if (NoObjectGeneratedError.isInstance(err)) {
        if (err.finishReason === "content-filter") throw refused(this.provider);
        if (err.finishReason === "length")
          throw new ModelError(`${choice.name} ran out of room before finishing the script.`);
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
      throw explain(err, context());
    } finally {
      clearTimeout(silent);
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

export interface ExplainContext {
  provider: string;
  model: string;
  /** The time limit, for the time-out message. */
  seconds?: number;
  answers?: LastAnswer | undefined;
}

const OVERLOADED = /overload|high demand|capacity|unavailable/i;

/**
 * Turns an API failure into something the user can act on. Overloads, rate limits and
 * time-outs are marked `busy`, so another model can take over.
 */
export function explain(err: unknown, at: ExplainContext): Error {
  if (err instanceof ModelError) return err;
  const { provider, model } = at;
  const cause = RetryError.isInstance(err) ? err.lastError : err;
  if (cause instanceof Error && (cause.name === "TimeoutError" || cause.name === "AbortError")) {
    const seconds = at.seconds ?? TIMEOUT_MS / 1000;
    const last = at.answers?.describe();
    const said = last ? ` ${provider}'s last answer was ${last}` : "";
    const why = `did not answer within ${seconds} seconds${last ? ` (last answer HTTP ${at.answers?.status})` : ""}`;
    return new ModelError(`${model} did not answer within ${seconds} seconds.${said}`, why);
  }
  const failed = httpFailure(cause);
  if (failed) {
    const { status: s, detail } = failed;
    if (s === 401 || s === 403)
      return new ModelError(`${provider} rejected the API key (HTTP ${s}). Check the secret.`);
    if (s === 404)
      return new ModelError(`${provider} has no model "${model}". Check the \`model\` input.`);
    if (s === 429) return rateLimited(provider, model, failed.body, detail);
    if (s !== undefined && s >= 500) {
      const later = /try again/i.test(detail) ? "" : " Try again later.";
      if (s === 503 || s === 529 || OVERLOADED.test(detail))
        return new ModelError(
          `${model} is overloaded (HTTP ${s})${detail ? `: ${detail}` : "."}${later}`,
          `was overloaded (HTTP ${s})`,
          true,
        );
      return new ModelError(
        `${model} is having problems (HTTP ${s})${detail ? `: ${detail}` : "."}${later}`,
        `failed (HTTP ${s})`,
        true,
      );
    }
    return new ModelError(
      `${provider} refused the request${s ? ` (HTTP ${s})` : ""}: ${failed.message}`,
    );
  }
  return cause instanceof Error ? cause : new Error(String(cause));
}

/**
 * The status of a failed call. Gemini can also answer HTTP 200 and then send its error,
 * such as an overload, inside the stream: the AI library reports that as a
 * StreamProviderError, which carries the status the error names.
 */
function httpFailure(
  cause: unknown,
): { status: number | undefined; detail: string; message: string; body?: string } | undefined {
  if (APICallError.isInstance(cause))
    return {
      status: cause.statusCode,
      detail: errorText(cause.responseBody ?? cause.message),
      message: cause.message,
      ...(cause.responseBody ? { body: cause.responseBody } : {}),
    };
  if (!StreamProviderError.isInstance(cause)) return undefined;
  const detail = errorText(cause.message);
  const status =
    cause.statusCode ?? (OVERLOADED.test(detail) ? 503 : cause.isRetryable ? 500 : undefined);
  return { status, detail, message: cause.message };
}

/**
 * A 429, with the quota that ran out and when it comes back, if the provider says. Google
 * names both: on 2026-12-30 its free tier allowed gemini-3.8-flash 20 requests a day.
 */
function rateLimited(provider: string, model: string, body: string | undefined, detail: string) {
  const quota = quotaInfo(body);
  const back = quota.retrySeconds === undefined ? undefined : inTime(quota.retrySeconds);
  const when = back ? `Try again in ${back}.` : "Comment the command again later.";
  if (quota.what) {
    const limit = quota.limit ? ` (limit ${quota.limit})` : "";
    return new ModelError(
      `${provider} quota for ${model} is used up (HTTP 429): ${quota.what}${limit}. ${when}`,
      quota.daily ? "used its daily quota (HTTP 429)" : "hit a rate limit (HTTP 429)",
    );
  }
  const said = detail ? `: ${detail.replace(/\.$/, "")}` : "";
  return new ModelError(
    `${provider} rate limit or quota reached (HTTP 429)${said}. ${when}`,
    "hit a rate limit (HTTP 429)",
  );
}

/** Google's QuotaFailure and RetryInfo details, from an error body. */
function quotaInfo(body: string | undefined): {
  what?: string;
  limit?: string;
  daily: boolean;
  retrySeconds?: number;
} {
  const info: ReturnType<typeof quotaInfo> = { daily: false };
  let details: unknown;
  try {
    details = (JSON.parse(body ?? "") as { error?: { details?: unknown } }).error?.details;
  } catch {}
  if (!Array.isArray(details)) return info;
  for (const d of details as Record<string, unknown>[]) {
    const type = String(d["@type"] ?? "");
    const violation = Array.isArray(d.violations)
      ? (d.violations[0] as Record<string, unknown> | undefined)
      : undefined;
    if (type.endsWith("QuotaFailure") && typeof violation?.description === "string") {
      info.what = violation.description.replace(/\s*See https?:\/\/\S+\s*$/, "").replace(/\.$/, "");
      if (typeof violation.quotaValue === "string") info.limit = violation.quotaValue;
      info.daily = /per ?day/i.test(`${violation.quotaId ?? ""} ${violation.description}`);
    }
    if (type.endsWith("RetryInfo") && typeof d.retryDelay === "string") {
      const seconds = Number.parseFloat(d.retryDelay);
      if (Number.isFinite(seconds)) info.retrySeconds = seconds;
    }
  }
  return info;
}

/** "40 seconds", "12 minutes", "about 18 hours". */
function inTime(seconds: number): string {
  if (seconds < 90) return `${Math.max(1, Math.round(seconds))} seconds`;
  if (seconds < 90 * 60) return `${Math.round(seconds / 60)} minutes`;
  return `about ${Math.round(seconds / 3600)} hours`;
}

/** Options for one Claude model. */
function claudeOptions(model: string): ProviderOptions {
  const anthropic = {
    // Newer models run safety classifiers that can decline security fixes. With the
    // default fallback the API retries on another Claude model within the same call.
    ...(/^claude-(opus-5|sonnet-5-5|fable)/.test(model) ? { fallbacks: "default" as const } : {}),
    ...(model.startsWith("claude-opus-5-5") ? { effort: "medium" as const } : {}),
  } satisfies AnthropicLanguageModelOptions;
  return { anthropic };
}

/** How long to wait before asking a busy last model again; tests make it short. */
type Waits = { retryDelaysMs?: number[] };

/** Claude, then each fallback in turn when one is overloaded or too slow. */
export function anthropicModel(
  model: string,
  apiKey: string,
  fallbacks: string[] = [],
  waits: Waits = {},
) {
  const answers = new LastAnswer();
  const provider = createAnthropic({ apiKey, fetch: answers.fetch });
  const choices = [model, ...fallbacks].map((name) => ({
    name,
    model: provider(name),
    options: claudeOptions(name),
  }));
  return new AiSdkModel(choices, "Anthropic", { answers, ...waits });
}

/** Gemini, then each fallback in turn when one is overloaded or too slow. */
export function googleModel(
  model: string,
  apiKey: string,
  fallbacks: string[] = [],
  waits: Waits = {},
) {
  const answers = new LastAnswer();
  const provider = createGoogle({ apiKey, fetch: answers.fetch });
  const choices = [model, ...fallbacks].map((name) => ({ name, model: provider(name) }));
  return new AiSdkModel(choices, "Google", { answers, ...waits });
}
