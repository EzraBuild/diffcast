import type { Inputs } from "../../action/inputs.ts";
import { anthropicModel, googleModel } from "./ai-sdk.ts";
import { ClaudeCliModel } from "./claude-cli.ts";
import type { ScriptModel } from "./types.ts";

export function createModel(
  inputs: Pick<Inputs, "provider" | "model" | "anthropicApiKey" | "googleApiKey">,
): ScriptModel {
  switch (inputs.provider) {
    case "anthropic":
      return anthropicModel(inputs.model, inputs.anthropicApiKey);
    case "google":
      return googleModel(inputs.model, inputs.googleApiKey);
    case "claude-cli":
      return new ClaudeCliModel(inputs.model);
  }
}
