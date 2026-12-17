import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import type { Octokit } from "@octokit/rest";

export interface Repo {
  owner: string;
  repo: string;
}

/** Where a PR's media lives. Not a branch or tag, so clones never download it. */
export const mediaRef = (pr: number) => `refs/diffcast/pr-${pr}`;

/**
 * Stores files in a hidden ref of the same repository and returns a link for each. Links
 * use the commit id, so a new push gets new links and no browser shows a stale GIF. In a
 * private repo only people with access can open them.
 */
export async function publishToRef(
  octokit: Octokit,
  { owner, repo }: Repo,
  pr: number,
  files: string[],
): Promise<string[]> {
  try {
    const tree = await Promise.all(
      files.map(async (path) => {
        const content = (await readFile(path)).toString("base64");
        const { data } = await octokit.git.createBlob({ owner, repo, content, encoding: "base64" });
        return { path: basename(path), mode: "100644", type: "blob", sha: data.sha } as const;
      }),
    );
    const { data: t } = await octokit.git.createTree({ owner, repo, tree });
    const message = `Diffcast media for #${pr}`;
    // No parent: the previous video becomes unreachable and GitHub can clean it up.
    const { data: commit } = await octokit.git.createCommit({
      owner,
      repo,
      message,
      tree: t.sha,
      parents: [],
    });
    const ref = mediaRef(pr);
    try {
      await octokit.git.createRef({ owner, repo, ref, sha: commit.sha });
    } catch (err) {
      if ((err as { status?: number }).status !== 422) throw err;
      const short = ref.replace(/^refs\//, "");
      await octokit.git.updateRef({ owner, repo, ref: short, sha: commit.sha, force: true });
    }
    const server = process.env.GITHUB_SERVER_URL ?? "https://github.com";
    return files.map((f) => `${server}/${owner}/${repo}/raw/${commit.sha}/${basename(f)}`);
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 403 || status === 404)
      throw new Error(
        "The token may not write to the repository. Give the job `contents: write`, or set `storage: artifact`.",
      );
    throw err;
  }
}
