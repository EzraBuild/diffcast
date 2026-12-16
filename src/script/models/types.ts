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
  generate(req: ModelRequest): Promise<ModelResult>;
}

/** A problem the user can act on: bad key, no credit, rate limit, refusal. */
export class ModelError extends Error {
  override readonly name = "ModelError";
}
