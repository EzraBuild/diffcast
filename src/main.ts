import { readFile } from "node:fs/promises";
import { join } from "node:path";
import * as core from "@actions/core";
import { retry } from "@octokit/plugin-retry";
import { Octokit } from "@octokit/rest";
import { StatusComment } from "./action/comment.ts";
import { resolveTrigger } from "./action/event.ts";
import { type Inputs, missingKey, readInputs } from "./action/inputs.ts";
import { canWrite } from "./action/permission.ts";
import { run } from "./action/run.ts";
import { onStop } from "./action/stop.ts";
import { jobSummary } from "./action/summary.ts";
import { warmVoice } from "./action/warm.ts";
import { safeText } from "./publish/body.ts";
import { createModel } from "./script/models/index.ts";
import { VERSION } from "./version.ts";

/** Retries GitHub's passing 5xx errors, so one hiccup doesn't end the run. */
const GitHub = Octokit.plugin(retry);

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Link to this workflow run, for error messages and the artifact. */
function runUrl(): string | undefined {
  const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID } = process.env;
  if (!GITHUB_SERVER_URL || !GITHUB_REPOSITORY || !GITHUB_RUN_ID) return undefined;
  return `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`;
}

async function skip(reason: string, explain?: string): Promise<void> {
  core.setOutput("status", "skipped");
  if (explain) core.notice(explain);
  await core.summary.addHeading("Diffcast", 3).addRaw(`Skipped: ${reason}.`, true).write();
}

/** Loads the voice model for the cache step that follows. No PR, no comment, no AI call. */
async function warm(inputs: Inputs): Promise<void> {
  const { seconds, dir } = await warmVoice(inputs.voice);
  core.info(`Voice model ready in ${seconds} s (${dir}). The next step saves it to the cache.`);
  core.setOutput("status", "warmed");
  const note = `Loaded the voice model in ${seconds} s, for the cache. Videos then skip the 326 MB download.`;
  await core.summary.addHeading("Diffcast", 3).addRaw(note, true).write();
}

/**
 * A failed video is always explained in the comment and in an annotation. It only fails the
 * job when fail-on-error is set, so a missing video never blocks a merge by surprise.
 */
async function fail(inputs: Inputs, comment: StatusComment, err: unknown): Promise<void> {
  const log = runUrl();
  core.setOutput("status", "failed");
  try {
    // Without the PR's comments, writing one could add a second Diffcast comment.
    if (!comment.loaded) await comment.load();
    const why = safeText(message(err)).slice(0, 500);
    await comment.status(`Could not make a video: ${why}${log ? ` ([log](${log}))` : ""}`);
    core.setOutput("comment-url", comment.url ?? "");
  } catch (e) {
    core.error(`Could not update the PR comment either: ${message(e)}`);
  }
  if (inputs.failOnError) core.setFailed(message(err));
  else core.error(`Diffcast could not make a video: ${message(err)}`);
}

async function main(): Promise<void> {
  const inputs = readInputs();
  const { anthropicApiKey, googleApiKey, elevenlabsApiKey, uploadToken } = inputs;
  for (const s of [anthropicApiKey, googleApiKey, elevenlabsApiKey, uploadToken])
    if (s) core.setSecret(s);
  const eventName = process.env.GITHUB_EVENT_NAME ?? "";
  const eventPath = process.env.GITHUB_EVENT_PATH;
  const payload: unknown = eventPath ? JSON.parse(await readFile(eventPath, "utf8")) : {};
  const [owner = "", repo = ""] = (process.env.GITHUB_REPOSITORY ?? "").split("/");

  const trigger = resolveTrigger(eventName, payload, inputs);
  core.info(`Diffcast ${VERSION}: ${eventName} -> ${trigger.kind} (${trigger.reason})`);
  if (trigger.kind === "skip") return skip(trigger.reason, trigger.explain);
  if (trigger.kind === "warm") return warm(inputs);

  // GitHub Enterprise has its own API address, and its token must never go to github.com.
  const baseUrl = process.env.GITHUB_API_URL;
  const octokit = new GitHub({
    auth: inputs.githubToken,
    userAgent: `diffcast/${VERSION}`,
    ...(baseUrl ? { baseUrl } : {}),
  });
  if (trigger.requestedBy && !(await canWrite(octokit, owner, repo, trigger.requestedBy)))
    return skip(`${trigger.requestedBy} does not have write access`);

  const secrets = [
    inputs.githubToken,
    inputs.anthropicApiKey,
    inputs.googleApiKey,
    inputs.elevenlabsApiKey,
    inputs.uploadToken,
  ];
  const comment = new StatusComment(octokit, owner, repo, trigger.pr, secrets.filter(Boolean));
  onStop(comment, () => comment.loaded);
  try {
    await comment.load();
    const keyProblem = missingKey(inputs);
    if (keyProblem) throw new Error(keyProblem);
    const outcome = await run({
      octokit,
      owner,
      repo,
      pr: trigger.pr,
      inputs,
      comment,
      model: inputs.scriptFile ? undefined : createModel(inputs),
      outDir: join(process.env.RUNNER_TEMP ?? "out", "diffcast"),
      runUrl: runUrl(),
      runId: process.env.GITHUB_RUN_ID,
      fresh: trigger.fresh,
      log: core.info,
      warn: core.warning,
    });
    core.setOutput("status", outcome.status);
    core.setOutput("comment-url", comment.url ?? "");
    if (outcome.video) {
      core.setOutput("video-path", outcome.video.videoPath);
      core.setOutput("gif-path", outcome.video.gifPath);
    }
    await core.summary.addRaw(jobSummary(outcome, comment.url)).write();
    if (outcome.error) {
      if (inputs.failOnError) core.setFailed(outcome.error);
      else core.error(`Diffcast could not make a video: ${outcome.error}`);
    }
  } catch (err) {
    await fail(inputs, comment, err);
  }
}

// Anything thrown here happened before there was a PR to comment on (bad inputs, no event).
// Awaited, so a run that can never finish exits with code 13 instead of passing quietly.
await main().catch((err: unknown) => core.setFailed(message(err)));
