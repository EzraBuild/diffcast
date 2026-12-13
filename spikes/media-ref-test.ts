/**
 * Spike #2: publish the GIF and MP4 to a hidden git ref (refs/diffcast/...) with the
 * Actions token, then reference them by commit SHA in a PR comment.
 *
 *   GITHUB_TOKEN=... node spikes/media-ref-test.ts <pr> <gif> <mp4>
 */
import { readFile } from "node:fs/promises";
import { Octokit } from "@octokit/rest";

const [pr, gif, mp4] = process.argv.slice(2);
const [owner = "", repo = ""] = (process.env.GITHUB_REPOSITORY ?? "").split("/");
if (!pr || !gif || !mp4 || !owner || !repo) throw new Error("usage: <pr> <gif> <mp4>");
const octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });

async function blob(path: string) {
  const content = (await readFile(path)).toString("base64");
  const { data } = await octokit.git.createBlob({ owner, repo, content, encoding: "base64" });
  return data.sha;
}

const tree = await octokit.git.createTree({
  owner,
  repo,
  tree: [
    { path: "preview.gif", mode: "100644", type: "blob", sha: await blob(gif) },
    { path: "video.mp4", mode: "100644", type: "blob", sha: await blob(mp4) },
  ],
});
const commit = await octokit.git.createCommit({
  owner,
  repo,
  message: `diffcast media for PR #${pr}`,
  tree: tree.data.sha,
  parents: [],
});
const ref = `refs/diffcast/pr-${pr}`;
try {
  await octokit.git.createRef({ owner, repo, ref, sha: commit.data.sha });
} catch {
  await octokit.git.updateRef({
    owner,
    repo,
    ref: ref.replace(/^refs\//, ""),
    sha: commit.data.sha,
    force: true,
  });
}
const base = `https://github.com/${owner}/${repo}/raw/${commit.data.sha}`;
const body = [
  `Spike #2 media-ref test: \`${ref}\` -> ${commit.data.sha.slice(0, 7)}`,
  "",
  `[![preview](${base}/preview.gif)](${base}/video.mp4)`,
  "",
  `[Watch the video](${base}/video.mp4)`,
].join("\n");
const c = await octokit.issues.createComment({ owner, repo, issue_number: Number(pr), body });
console.log("comment:", c.data.html_url);
