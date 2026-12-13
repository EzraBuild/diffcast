import { spawn } from "node:child_process";
import { once } from "node:events";
import type { ModelRequest, ModelResult, ScriptModel } from "./types.ts";

const NO_TOOLS = "Bash Edit Write Read Glob Grep WebFetch WebSearch Agent NotebookEdit TodoWrite";

/**
 * Development backend: runs the local `claude` CLI in print mode with no tools.
 * Used for spikes and evals on a machine without an API key. Not used in the Action.
 */
export class ClaudeCliModel implements ScriptModel {
  readonly name: string;
  private readonly model: string;

  constructor(model = "claude-opus-5-5") {
    this.model = model;
    this.name = `claude-cli:${model}`;
  }

  async generate(req: ModelRequest): Promise<ModelResult> {
    const args = [
      "-p",
      "--model",
      this.model,
      "--output-format",
      "json",
      "--json-schema",
      JSON.stringify(req.jsonSchema),
      "--system-prompt",
      req.system,
      "--strict-mcp-config",
      "--no-session-persistence",
      "--setting-sources",
      "",
      "--disallowedTools",
      NO_TOOLS,
    ];
    const proc = spawn("claude", args, { stdio: ["pipe", "pipe", "pipe"], shell: false });
    let out = "";
    let err = "";
    proc.stdout.on("data", (d: Buffer) => {
      out += d.toString();
    });
    proc.stderr.on("data", (d: Buffer) => {
      err += d.toString();
    });
    proc.stdin.end(req.prompt);
    const [code] = (await once(proc, "close")) as [number | null];
    if (code !== 0)
      throw new Error(`claude CLI exited with ${code}: ${err.slice(-500) || out.slice(-500)}`);
    const res = JSON.parse(out) as {
      structured_output?: unknown;
      is_error?: boolean;
      result?: string;
      total_cost_usd?: number;
      usage?: {
        input_tokens?: number;
        cache_creation_input_tokens?: number;
        output_tokens?: number;
      };
    };
    if (res.is_error || res.structured_output === undefined)
      throw new Error(
        `claude CLI returned no structured output: ${String(res.result).slice(0, 300)}`,
      );
    const result: ModelResult = { object: res.structured_output };
    if (res.usage?.output_tokens !== undefined) result.outputTokens = res.usage.output_tokens;
    if (res.total_cost_usd !== undefined) result.costUsd = res.total_cost_usd;
    return result;
  }
}
