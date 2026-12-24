import { readFile, stat } from "node:fs/promises";
import { basename, extname } from "node:path";

const TYPES: Record<string, string> = { ".mp4": "video/mp4", ".gif": "image/gif" };
/** GitHub's limit for video on free plans; paid plans allow 100 MB. */
export const FREE_VIDEO_LIMIT = 10_000_000;

/** Attachments go to github.com's own upload service, which GitHub Enterprise doesn't use. */
export const canAttach = (server = process.env.GITHUB_SERVER_URL) =>
  !server || server === "https://github.com";

/**
 * Uploads a file as a comment attachment, which GitHub shows as an inline player. This is
 * the endpoint `gh pr comment --attach` uses. It only takes a person's token (OAuth or a
 * classic PAT); the token Actions provides gets a 404.
 */
export async function attach(path: string, token: string, repositoryId: number): Promise<string> {
  const url = new URL("https://uploads.github.com/user-attachments/assets");
  url.searchParams.set("name", basename(path));
  url.searchParams.set("content_type", TYPES[extname(path)] ?? "application/octet-stream");
  url.searchParams.set("repository_id", String(repositoryId));
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/octet-stream",
      "Content-Length": String((await stat(path)).size),
    },
    body: new Uint8Array(await readFile(path)),
  });
  const text = await res.text();
  if (!res.ok) {
    const why =
      res.status === 404 || res.status === 401 || res.status === 403
        ? "upload-token must be a classic token or OAuth token from someone who can push here"
        : text.slice(0, 200);
    throw new Error(`GitHub refused the attachment (HTTP ${res.status}): ${why}`);
  }
  const asset = JSON.parse(text) as { url?: string };
  if (!asset.url) throw new Error("GitHub returned no link for the attachment");
  return asset.url;
}
