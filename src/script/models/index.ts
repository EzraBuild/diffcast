import type { Inputs } from "../../action/inputs.ts";
import { anthropicModel, googleModel } from "./ai-sdk.ts";
import { ClaudeCliModel } from "./claude-cli.ts";
import type { ScriptModel } from "./types.ts";

export function createModel(
  inputs: Pick<
    Inputs,
    "provider" | "model" | "fallbackModels" | "anthropicApiKey" | "googleApiKey"
  >,
): ScriptModel {
  switch (inputs.provider) {
    case "anthropic":
      return anthropicModel(inputs.model, inputs.anthropicApiKey, inputs.fallbackModels);
    case "google":
      return googleModel(inputs.model, inputs.googleApiKey, inputs.fallbackModels);
    case "claude-cli":
      return new ClaudeCliModel(inputs.model);
  }
}
