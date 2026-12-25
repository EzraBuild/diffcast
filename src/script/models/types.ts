export interface ModelRequest {
  system: string;
  /** The pull request. Large and the same on every turn, so providers can cache it. */
  context: string;
  task: string;
  /** Set on a repair turn: what the model wrote, and what is wrong with it. */
  previous?: { output: unknown; feedback: string };
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
}

export interface ModelResult {
  /** The parsed JSON, not yet checked against the schema. */
  object: unknown;
  usage: Usage;
}

/** Something that writes a scene list for a pull request. */
export interface ScriptModel {
  /** Shown in the comment, like "claude-opus-5-5". */
  readonly name: string;
  /** Set when the first model gave way to another, with why: "gemini-3.8-flash was overloaded (HTTP 503)". */
  readonly switched?: string | undefined;
  /**
   * `onPartial` gets the answer as it grows, if the backend streams. Its last sentence may
   * be cut off mid-word, and nothing in it is checked yet.
   */
  generate(req: ModelRequest, onPartial?: (draft: unknown) => void): Promise<ModelResult>;
}

/** A problem the user can act on: bad key, no credit, rate limit, refusal. */
export class ModelError extends Error {
  override readonly name = "ModelError";
  /**
   * Set when the model was overloaded, rate limited or too slow, so another model may do
   * better: a short reason like "was overloaded (HTTP 503)".
   */
  readonly busy: string | undefined;

  constructor(message: string, busy?: string) {
    super(message);
    this.busy = busy;
  }
}
