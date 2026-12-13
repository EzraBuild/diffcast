export interface ModelRequest {
  system: string;
  prompt: string;
  jsonSchema: Record<string, unknown>;
}

export interface ModelResult {
  object: unknown;
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
}

/** Something that returns one JSON object for a prompt. */
export interface ScriptModel {
  readonly name: string;
  generate(req: ModelRequest): Promise<ModelResult>;
}
