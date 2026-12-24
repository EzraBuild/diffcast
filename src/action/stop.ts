import * as core from "@actions/core";
import type { StatusComment } from "./comment.ts";

type Proc = Pick<NodeJS.Process, "once" | "exit">;

/**
 * On cancel or timeout the runner sends SIGINT, then SIGTERM 7.5 seconds later. The
 * comment then says the run stopped, instead of "drawing the video" forever.
 */
export function onStop(
  comment: Pick<StatusComment, "status">,
  loaded: () => boolean,
  proc: Proc = process,
): void {
  let stopping = false;
  const stop = async (signal: NodeJS.Signals) => {
    if (stopping) return;
    stopping = true;
    core.warning(`Stopped by ${signal}: the run was cancelled or reached its time limit.`);
    // Before the comments are read, writing could add a second Diffcast comment.
    if (loaded()) {
      const said = comment
        .status("Stopped before the video was ready: the run was cancelled or ran out of time.")
        .catch(() => {});
      await Promise.race([said, new Promise((ok) => setTimeout(ok, 5000))]);
    }
    proc.exit(1);
  };
  proc.once("SIGINT", stop);
  proc.once("SIGTERM", stop);
}
