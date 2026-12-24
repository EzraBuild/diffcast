import { setTimeout as sleep } from "node:timers/promises";
import type { Octokit } from "@octokit/rest";
import type { PullRequestContext } from "../context/types.ts";
import { Browser, type Shot } from "./browser.ts";
import { visibleChange } from "./compare.ts";
import { changedRoute, findPreview } from "./find.ts";

export interface PreviewShots {
  route: string;
  after: Buffer;
  before?: Buffer;
}

/** Less than this share of the page is noise. One added word is about 0.0003. */
const MIN_CHANGE = 0.0001;
const SIZE = { width: 1440, height: 1000, maxHeight: 2600 };
/** The whole scene, both pages included. After this the video goes ahead without it. */
const DEADLINE_MS = 90_000;

/** A reason this shot must not be used, if any. */
export function rejectShot(shot: Pick<Shot, "url" | "status" | "title">, asked: string) {
  const { hostname } = new URL(asked);
  if (shot.status >= 400) return `it answered HTTP ${shot.status}`;
  // Protected previews send visitors to a login page on another site.
  if (new URL(shot.url).hostname !== hostname) return "it redirects to another site (a login?)";
  if (/^(log ?in|sign ?in|authentication required)\b/i.test(shot.title)) return "it asks to log in";
  return undefined;
}

/**
 * Screenshots the changed page on the PR's preview deployment, and on the live site to
 * compare. Returns undefined when there is nothing to show; `log` says why. Never throws:
 * this scene is a bonus.
 */
export async function capturePreview(
  octokit: Octokit,
  ctx: PullRequestContext,
  log: (line: string) => void,
  deadline = DEADLINE_MS,
  /** Stops early, for example when the script failed and no video will be made. */
  stop?: AbortSignal,
): Promise<PreviewShots | undefined> {
  const route = changedRoute(ctx.files);
  if (!route || stop?.aborted) return undefined;
  const opened: { browser?: Browser } = {};
  const giveUp = new AbortController();
  const late = sleep(deadline, undefined, { signal: giveUp.signal }).then(
    () => {
      log(`preview: gave up after ${deadline / 1000} seconds`);
      return undefined;
    },
    () => undefined,
  );
  const stopped = new Promise<undefined>((resolve) => {
    stop?.addEventListener("abort", () => resolve(undefined), { once: true });
    giveUp.signal.addEventListener("abort", () => resolve(undefined), { once: true });
  });
  try {
    return await Promise.race([shootBoth(octokit, ctx, route, log, opened), late, stopped]);
  } finally {
    giveUp.abort();
    // Closing Chrome also ends any call still waiting on it.
    await opened.browser?.close();
  }
}

async function shootBoth(
  octokit: Octokit,
  ctx: PullRequestContext,
  route: string,
  log: (line: string) => void,
  opened: { browser?: Browser },
): Promise<PreviewShots | undefined> {
  try {
    const [owner = "", repo = ""] = ctx.repo.split("/");
    const urls = await findPreview(octokit, owner, repo, ctx.headSha);
    if (!urls) {
      log("preview: no deployment found for this commit");
      return undefined;
    }
    const chrome = await Browser.launch();
    opened.browser = chrome;
    const shoot = async (base: string) => {
      const url = new URL(route, base).href;
      // The browser only ever opens the deployment it was given.
      if (new URL(url).origin !== new URL(base).origin)
        throw new Error(`${route} would leave ${base}, so it was not opened`);
      const shot = await chrome.capture(url, SIZE);
      const why = rejectShot(shot, url);
      if (why) throw new Error(`${url} was skipped: ${why}`);
      return shot.png;
    };
    const after = await shoot(urls.after);
    let before: Buffer | undefined;
    if (urls.before) {
      // A page that is new in this PR is not on the live site, so a failure here is fine.
      before = await shoot(urls.before).catch((err: Error) => {
        log(`preview: no live page to compare: ${err.message}`);
        return undefined;
      });
    }
    if (before && (await visibleChange(before, after)) < MIN_CHANGE) {
      log(`preview: ${route} looks the same on the live site, so it is not shown`);
      return undefined;
    }
    return before ? { route, after, before } : { route, after };
  } catch (err) {
    const status = (err as { status?: number }).status;
    const hint = status === 403 ? " Add deployments: read and statuses: read to show the UI." : "";
    log(`preview: ${err instanceof Error ? err.message : String(err)}.${hint}`);
    return undefined;
  }
}
