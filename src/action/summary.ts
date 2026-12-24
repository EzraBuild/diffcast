import type { Outcome } from "./run.ts";

const WHAT: Record<Outcome["status"], string> = {
  done: "Made a video",
  reused: "Kept the video: no code changed since it was made",
  "text-only": "Posted a short note: nothing in this PR is worth a video",
  failed: "Posted the walkthrough as text: the video could not be made",
};

/** The job summary shown on the run's page: what happened, where, and how long each step took. */
export function jobSummary(outcome: Outcome, commentUrl?: string): string {
  const lines = ["### Diffcast", "", WHAT[outcome.status]];
  if (commentUrl) lines.push("", `[Open the comment](${commentUrl})`);
  const v = outcome.video;
  if (v) lines.push("", `Video: ${v.duration.toFixed(0)} s, ${(v.videoBytes / 1e6).toFixed(1)} MB`);
  if (outcome.error) lines.push("", `Error: ${outcome.error.replace(/\s+/g, " ").slice(0, 300)}`);
  const steps = Object.entries(outcome.steps);
  if (steps.length) {
    const total = steps.reduce((n, [, s]) => n + s, 0);
    lines.push("", "| Step | Seconds |", "| --- | ---: |");
    for (const [name, seconds] of steps) lines.push(`| ${name} | ${seconds.toFixed(1)} |`);
    lines.push(`| **Total** | **${total.toFixed(1)}** |`);
  }
  return `${lines.join("\n")}\n`;
}
