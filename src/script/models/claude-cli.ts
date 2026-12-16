import { spawn } from "node:child_process";
import { once } from "node:events";
import { scriptJsonSchema } from "../schema.ts";
import type { ModelRequest, ModelResult, ScriptModel } from "./types.ts";

const NO_TOOLS = "Bash Edit Write Read Glob Grep WebFetch WebSearch Agent NotebookEdit TodoWrite";

interface CliReply {
  structured_output?: unknown;
  is_error?: boolean;
  result?: string;
  usage?: {
    input_tokens?: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
    output_tokens?: number;
  };
}

/** Runs the local `claude` CLI once, with no tools, and returns its structured output. */
export async function askClaudeCli(
  model: string,
  system: string,
  prompt: string,
  jsonSchema: Record<string, unknown>,
): Promise<ModelResult> {
  const args = ["-p", "--model", model, "--output-format", "json"];
  args.push("--json-schema", JSON.stringify(jsonSchema), "--system-prompt", system);
  args.push("--strict-mcp-config", "--no-session-persistence", "--setting-sources", "");
  args.push("--disallowedTools", NO_TOOLS);
  const proc = spawn("claude", args, { stdio: ["pipe", "pipe", "pipe"], shell: false });
  let out = "";
  let err = "";
  proc.stdout.on("data", (d: Buffer) => {
    out += d.toString();
  });
  proc.stderr.on("data", (d: Buffer) => {
    err += d.toString();
  });
  proc.stdin.end(prompt);
  const [code] = (await once(proc, "close")) as [number | null];
  if (code !== 0)
    throw new Error(`claude CLI exited with ${code}: ${err.slice(-500) || out.slice(-500)}`);
  const res = JSON.parse(out) as CliReply;
  if (res.is_error || res.structured_output === undefined)
    throw new Error(
      `claude CLI returned no structured output: ${String(res.result).slice(0, 300)}`,
    );
  const u = res.usage ?? {};
  const cachedTokens = u.cache_read_input_tokens ?? 0;
  return {
    object: res.structured_output,
    usage: {
      inputTokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + cachedTokens,
      outputTokens: u.output_tokens ?? 0,
      cachedTokens,
    },
  };
}

/**
 * Development backend for a machine without an API key. Used for evals, not in the Action.
 */
export class ClaudeCliModel implements ScriptModel {
  readonly name: string;

  constructor(model = "claude-opus-5-5") {
    this.name = model;
  }

  generate(req: ModelRequest): Promise<ModelResult> {
    const parts = [req.context, req.task];
    if (req.previous)
      parts.push(
        `You wrote this scene list:\n${JSON.stringify(req.previous.output)}`,
        req.previous.feedback,
      );
    return askClaudeCli(this.name, req.system, parts.join("\n\n"), scriptJsonSchema());
  }
}
