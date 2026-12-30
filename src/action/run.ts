import { readFile } from "node:fs/promises";
import type { Octokit } from "@octokit/rest";
import { fingerprint } from "../context/fingerprint.ts";
import { formatContext, type PromptContext } from "../context/format.ts";
import { gatherContext } from "../context/github.ts";
import type { PullRequestContext } from "../context/types.ts";
import { makeVideo, type VideoInput, type VideoResult } from "../pipeline.ts";
import { capturePreview } from "../preview/capture.ts";
import { attach, canAttach, FREE_VIDEO_LIMIT } from "../publish/attach.ts";
import { failedVideoBody, type Media, textOnlyBody, videoBody } from "../publish/body.ts";
import { publishToRef } from "../publish/ref.ts";
import { draftLines, generateScript } from "../script/generate.ts";
import type { ScriptModel } from "../script/models/types.ts";
import { Script } from "../script/schema.ts";
import { validateScript } from "../script/validate.ts";
import { EarlySpeech } from "../tts/early.ts";
import { type VoiceLoader, voicesFor, warmFirst } from "../tts/voices.ts";
import { VERSION } from "../version.ts";
import type { StatusComment } from "./comment.ts";
import type { Inputs } from "./inputs.ts";

export interface RunInput {
  octokit: Octokit;
  owner: string;
  repo: string;
  pr: number;
  inputs: Inputs;
  comment: StatusComment;
  /** Not needed when inputs.scriptFile is set. */
  model: ScriptModel | undefined;
  outDir: string;
  runUrl?: string | undefined;
  runId?: string | undefined;
  log: (line: string) => void;
  warn: (line: string) => void;
  /** For tests. */
  render?: (input: VideoInput) => Promise<VideoResult>;
  /** For tests. By default the inputs' voices, the first loading at once. */
  voices?: VoiceLoader[];
  /** Make a new video even when the code is unchanged (someone asked for one). */
  fresh?: boolean | undefined;
  capture?: typeof capturePreview;
}

export interface Outcome {
  status: "done" | "text-only" | "failed" | "reused";
  /** Seconds each step took, in order, for the job summary. */
  steps: Record<string, number>;
  video?: VideoResult;
  error?: string;
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

async function writeScript(
  r: RunInput,
  ctx: PullRequestContext,
  onDraft?: (draft: unknown, done: boolean) => void,
): Promise<{ script: Script; shown: PromptContext; by: string; switched?: string | undefined }> {
  if (r.inputs.scriptFile) {
    const script = Script.parse(JSON.parse(await readFile(r.inputs.scriptFile, "utf8")));
    const shown = formatContext(ctx);
    for (const p of validateScript(script, ctx, shown))
      r.warn(`The prepared script does not match this PR: ${p.message}`);
    return { script, shown, by: "a prepared script" };
  }
  if (!r.model) throw new Error("No model to write the script with");
  const model = r.model;
  let res: Awaited<ReturnType<typeof generateScript>>;
  try {
    res = await generateScript(model, ctx, onDraft ? { onDraft } : {});
  } catch (err) {
    for (const w of model.retried ?? []) r.log(`${w}.`);
    // The model switched to may have failed too, so don't say it wrote anything.
    if (model.switched) r.warn(`Switched to ${model.name} because ${model.switched}.`);
    throw err;
  }
  for (const w of model.retried ?? []) r.log(`${w}.`);
  if (model.switched) r.warn(`${model.name} wrote the script because ${model.switched}.`);
  const u = res.usage;
  r.log(
    `script: ${res.turns} turn(s), ${u.inputTokens} tokens in (${u.cachedTokens} cached), ${u.outputTokens} out`,
  );
  for (const line of draftLines(res)) r.log(line);
  for (const c of res.cut) r.warn(`Cut from the video because the PR does not support it: ${c}`);
  return { script: res.script, shown: res.prompt, by: model.name, switched: model.switched };
}

/** Puts the video where the inputs say. A storage problem costs the preview, not the run. */
async function store(r: RunInput, ctx: PullRequestContext, video: VideoResult) {
  const media: Media = {};
  const notes: string[] = [];
  if (r.runUrl) media.run = r.runUrl;
  if (r.inputs.uploadToken && !canAttach()) {
    r.warn("upload-token only works on github.com, so the video is stored without a player.");
    notes.push("the inline player only works on github.com");
  } else if (r.inputs.uploadToken) {
    try {
      if (video.videoBytes > FREE_VIDEO_LIMIT)
        r.warn("The video is over 10 MB, which GitHub refuses on free plans.");
      const { data } = await r.octokit.repos.get({ owner: r.owner, repo: r.repo });
      media.player = await attach(video.videoPath, r.inputs.uploadToken, data.id);
      return { media, notes };
    } catch (err) {
      r.warn(`No inline player: ${message(err)}`);
      notes.push("the inline player needs a working `upload-token`");
    }
  }
  if (r.inputs.storage === "ref") {
    try {
      const where = { owner: r.owner, repo: r.repo };
      const files = [video.gifPath, video.videoPath];
      const [gif, mp4] = await publishToRef(r.octokit, where, ctx.number, files);
      if (gif) media.gif = gif;
      if (mp4) media.video = mp4;
    } catch (err) {
      r.warn(`No preview in the comment: ${message(err)}`);
      notes.push("no preview: the job needs `contents: write`");
    }
  }
  return { media, notes };
}

/** One full run for a PR: read it, write the script, make the video, post it. */
export async function run(r: RunInput): Promise<Outcome> {
  const { comment, inputs } = r;
  const steps: Record<string, number> = {};
  const timed = async <T>(name: string, work: () => Promise<T>): Promise<T> => {
    const t0 = performance.now();
    try {
      return await work();
    } finally {
      steps[name] = Number(((performance.now() - t0) / 1000).toFixed(1));
    }
  };
  await comment.status("Reading the pull request. This comment updates when the video is ready.");
  const opts = r.runId ? { ownRunId: r.runId } : {};
  const ctx = await timed("Read the pull request", () =>
    gatherContext(r.octokit, r.owner, r.repo, r.pr, opts),
  );
  r.log(
    `PR #${ctx.number}: ${ctx.shape}, ${ctx.files.length} files, +${ctx.additions} -${ctx.deletions}`,
  );
  for (const n of ctx.notes) r.warn(n);

  const text = textOnlyBody(ctx);
  if (text) {
    await comment.publish(text);
    return { status: "text-only", steps };
  }

  const sha = `\`${ctx.headSha.slice(0, 7)}\``;
  // Nothing the video talks about changed (a merge from main, a reworded commit, a re-run):
  // keep it, and save the AI call and the runner time.
  const { voice, elevenlabsVoice, theme, provider, model, scriptFile } = inputs;
  const settings = [VERSION, voice, elevenlabsVoice, theme, provider, model, scriptFile].join("|");
  const print = fingerprint(ctx, settings);
  if (!r.fresh && comment.videoFingerprint === print) {
    r.log(`The code is unchanged since the video was made (fingerprint ${print}); keeping it.`);
    await comment.status(
      `No code changes since this video was made, so it still applies to ${sha}. Comment \`${inputs.command}\` to make a new one.`,
    );
    return { status: "reused", steps };
  }
  await comment.status(`Writing the script for ${sha}.`);
  // Neither needs the script, so both run while the AI writes it.
  const capture = r.capture ?? capturePreview;
  const stopPreview = new AbortController();
  const previewing = inputs.preview
    ? capture(r.octokit, ctx, r.log, undefined, stopPreview.signal)
    : Promise.resolve(undefined);
  // The free voice speaks finished sentences while the AI writes the rest. The paid one
  // would bill for sentences the checks may cut, so it waits for the final script.
  const loaders = r.voices ?? voicesFor(inputs, r.log);
  const first = loaders[0];
  const early = first && !first.paid ? new EarlySpeech(first) : undefined;
  const voices = early ? [early.load, ...loaders.slice(1)] : warmFirst(loaders);
  const onDraft = early && ((draft: unknown, done: boolean) => early.hint(draft, done));
  let written: Awaited<ReturnType<typeof writeScript>>;
  try {
    written = await timed("Write and check the script", () => writeScript(r, ctx, onDraft));
  } catch (err) {
    early?.close();
    stopPreview.abort();
    await previewing;
    throw err;
  }
  const { script, shown, by, switched } = written;

  await comment.status(`Recording and drawing the video for ${sha}. This takes a minute or two.`);
  const preview = await timed("Finish the preview", () => previewing);
  let video: VideoResult;
  try {
    const make = r.render ?? makeVideo;
    video = await make({
      ctx,
      shown,
      script,
      outDir: r.outDir,
      voices,
      theme: inputs.theme,
      preview,
      log: r.log,
    });
  } catch (err) {
    // The script already passed its checks, so the reader still gets the walkthrough.
    await comment.publish(failedVideoBody(script, message(err), r.runUrl));
    return { status: "failed", error: message(err), steps };
  }
  if (early?.reuse.asked)
    r.log(
      `speak: ${early.reuse.early} of ${early.reuse.asked} sentences were started while the script was written`,
    );
  for (const [name, seconds] of Object.entries(video.timings))
    steps[name[0]?.toUpperCase() + name.slice(1)] = seconds;

  const { media, notes } = await timed("Store the video", () => store(r, ctx, video));
  if (video.silent) {
    r.warn(`The video has captions but no voice: ${video.silent}`);
    notes.push("no voice this time, captions only");
  }
  if (video.fontProblem) {
    r.warn(`Some characters may show as boxes: ${video.fontProblem}`);
    notes.push("some Chinese, Japanese or Korean characters may show as boxes");
  }
  if (video.voiceChanged) {
    r.warn(`The free voice read this video: ${video.voiceChanged}`);
    notes.push(`read by the free voice, because ${video.voiceChanged}`);
  }
  await timed("Post the comment", () =>
    comment.publish(
      videoBody({
        ctx,
        script,
        chapters: video.chapters,
        duration: video.duration,
        videoBytes: video.videoBytes,
        media,
        model: by,
        switched,
        version: VERSION,
        command: inputs.command,
        notes,
        fingerprint: print,
      }),
    ),
  );
  return { status: "done", video, steps };
}
