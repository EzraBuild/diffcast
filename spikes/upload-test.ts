/**
 * Spike #2: can the Actions GITHUB_TOKEN upload a GIF and an MP4 as user attachments,
 * the way `gh pr comment --attach` does, and post them in a PR comment?
 *
 *   GITHUB_TOKEN=... node spikes/upload-test.ts <pr-number> <gif> <mp4> <label>
 */
import { readFile, stat } from "node:fs/promises";
import { basename } from "node:path";

const [pr, gif, mp4, label = "test"] = process.argv.slice(2);
const token = process.env.GITHUB_TOKEN;
const repo = process.env.GITHUB_REPOSITORY;
const repoId = process.env.GITHUB_REPOSITORY_ID;
if (!pr || !gif || !mp4 || !token || !repo || !repoId) {
  throw new Error(
    "Need <pr> <gif> <mp4>, GITHUB_TOKEN, GITHUB_REPOSITORY and GITHUB_REPOSITORY_ID",
  );
}

async function upload(
  path: string,
  contentType: string,
): Promise<{ status: number; url?: string; body: string }> {
  const url = new URL("https://uploads.github.com/user-attachments/assets");
  url.searchParams.set("name", basename(path));
  url.searchParams.set("content_type", contentType);
  url.searchParams.set("repository_id", repoId as string);
  const size = (await stat(path)).size;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/octet-stream",
      "Content-Length": String(size),
    },
    body: await readFile(path),
  });
  const body = await res.text();
  let assetUrl: string | undefined;
  try {
    assetUrl = (JSON.parse(body) as { url?: string }).url;
  } catch {}
  return { status: res.status, url: assetUrl, body: body.slice(0, 300) };
}

const g = await upload(gif, "image/gif");
console.log("gif upload:", g.status, g.url ?? g.body);
const v = await upload(mp4, "video/mp4");
console.log("mp4 upload:", v.status, v.url ?? v.body);

const lines = [`Spike #2 upload test (${label}): gif ${g.status}, mp4 ${v.status}.`];
if (g.url) lines.push("", `![preview](${g.url})`);
if (v.url) lines.push("", v.url);
const res = await fetch(`https://api.github.com/repos/${repo}/issues/${pr}/comments`, {
  method: "POST",
  headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
  body: JSON.stringify({ body: lines.join("\n") }),
});
console.log("comment:", res.status, ((await res.json()) as { html_url?: string }).html_url);
if (!g.url || !v.url) process.exitCode = 1;
