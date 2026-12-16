import type { Octokit } from "@octokit/rest";

/** True when the user can push to the repo. GitHub reports "maintain" as "write" here. */
export async function canWrite(
  octokit: Octokit,
  owner: string,
  repo: string,
  username: string,
): Promise<boolean> {
  try {
    const { data } = await octokit.repos.getCollaboratorPermissionLevel({ owner, repo, username });
    return data.permission === "admin" || data.permission === "write";
  } catch (err) {
    if ((err as { status?: number }).status === 404) return false;
    throw err;
  }
}
