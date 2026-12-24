import type { Octokit } from "@octokit/rest";
import type { FileChange } from "../context/types.ts";

export interface PreviewUrls {
  after: string;
  /** The live site, for comparison. Missing on a first deployment. */
  before?: string;
}

const isWeb = (u: string | null | undefined): u is string => /^https:\/\//.test(u ?? "");

interface Deployed {
  url: string;
  environment: string;
}

/** The newest successful deployment that matches. */
async function deployed(
  octokit: Octokit,
  where: { owner: string; repo: string },
  query: { sha?: string; environment?: string },
): Promise<Deployed | undefined> {
  const { data } = await octokit.repos.listDeployments({ ...where, ...query, per_page: 10 });
  for (const d of data) {
    const { data: statuses } = await octokit.repos.listDeploymentStatuses({
      ...where,
      deployment_id: d.id,
      per_page: 10,
    });
    const url = statuses.find((s) => s.state === "success")?.environment_url;
    if (isWeb(url)) return { url, environment: d.environment };
  }
  return undefined;
}

/**
 * Finds the preview of a commit and the live site to compare it with. A repo can deploy
 * several sites, so "before" must be the same one: comparing two sites would be a lie.
 */
export async function findPreview(
  octokit: Octokit,
  owner: string,
  repo: string,
  sha: string,
): Promise<PreviewUrls | undefined> {
  const where = { owner, repo };
  const preview = await deployed(octokit, where, { sha });
  if (preview) {
    // Vercel names them "Preview" and "Production", or "Preview – web" and "Production – web".
    const live = /^preview\b/i.test(preview.environment)
      ? await deployed(octokit, where, {
          environment: preview.environment.replace(/^preview/i, "Production"),
        })
      : undefined;
    return live && live.url !== preview.url
      ? { after: preview.url, before: live.url }
      : { after: preview.url };
  }
  const { data } = await octokit.repos.getCombinedStatusForRef({ ...where, ref: sha });
  for (const s of data.statuses) {
    if (!/^netlify\//.test(s.context) || s.state !== "success" || !isWeb(s.target_url)) continue;
    // "deploy-preview-12--my-site.netlify.app" is a preview of "my-site.netlify.app".
    const host = new URL(s.target_url).hostname;
    const site = /^deploy-preview-\d+--([\w-]+\.netlify\.app)$/.exec(host)?.[1];
    if (site) return { after: `https://${host}`, before: `https://${site}` };
  }
  return undefined;
}

/** Route of a page file in Next.js, Astro, SvelteKit or Nuxt, if it has a fixed address. */
export function routeOf(path: string): string | undefined {
  // "page.tsx" must be the whole file name: "homepage.tsx" is a component.
  const app = /(?:^|\/)app\/(?:(.*)\/)?page\.(?:tsx?|jsx?|mdx?)$/.exec(path);
  const pages = /(?:^|\/)(?:src\/)?pages\/(.+)\.(?:tsx?|jsx?|mdx?|vue|astro)$/.exec(path);
  const kit = /(?:^|\/)src\/routes\/(?:(.*)\/)?\+page\.svelte$/.exec(path);
  const found = app ?? kit ?? pages;
  if (!found) return undefined;
  const all = (found[1] ?? "").split("/").filter((p) => p !== "");
  // API routes, and private folders and files such as _app or _components, are not pages.
  if (all[0] === "api" || all.some((p) => p.startsWith("_"))) return undefined;
  const parts = all.filter((p) => !/^\(.*\)$/.test(p) && !p.startsWith("@"));
  // "[id]" needs a real value, which a file name cannot give.
  if (parts.some((p) => p.includes("["))) return undefined;
  if (parts.at(-1) === "index") parts.pop();
  // Encoded, so no file name can turn the route into another host ("/\evil.example").
  return `/${parts.map(encodeURIComponent).join("/")}`;
}

/**
 * The page to show: the one whose own file changed most. Shared components are left out on
 * purpose. The live site moves on while a PR is open, so on a page the PR did not touch,
 * the differences are often someone else's.
 */
export function changedRoute(files: FileChange[]): string | undefined {
  const size = (f: FileChange) => f.additions + f.deletions;
  return files
    .filter((f) => f.status !== "removed" && !f.skipped && f.kind !== "test")
    .toSorted((a, b) => size(b) - size(a))
    .map((f) => routeOf(f.path))
    .find((r) => r !== undefined);
}
