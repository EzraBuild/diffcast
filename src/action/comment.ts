import type { Octokit } from "@octokit/rest";
import { markedFingerprint } from "../publish/body.ts";

export const MARKER = "<!-- diffcast -->";
const CONTENT_START = "<!-- diffcast:content -->";
const CONTENT_END = "<!-- /diffcast:content -->";

export interface CommentParts {
  /** One status line at the top, or empty when the content is current. */
  status: string;
  /** The video, summary and chapters. Kept across status changes. */
  content: string;
}

export function renderComment(parts: CommentParts): string {
  const lines = [MARKER, "### Diffcast"];
  if (parts.status) lines.push("", parts.status);
  if (parts.content) lines.push("", CONTENT_START, parts.content, CONTENT_END);
  return lines.join("\n");
}

/** The content section of an existing Diffcast comment, so a new run can keep showing it. */
export function existingContent(body: string): string {
  const start = body.indexOf(CONTENT_START);
  const end = body.indexOf(CONTENT_END);
  if (start < 0 || end < start) return "";
  return body.slice(start + CONTENT_START.length, end).trim();
}

export interface PrComment {
  id: number;
  url: string;
  body: string;
}

interface Listed {
  body?: string | undefined;
  user?: { login: string; type?: string | undefined } | null | undefined;
}

/**
 * A comment Diffcast wrote: it starts with the marker and comes from a bot (the Actions
 * token) or from the token's own user. Anyone can type the marker, so the author counts.
 */
export const isOurs = (c: Listed, self?: string) =>
  (c.body ?? "").startsWith(MARKER) &&
  (c.user?.type === "Bot" || (self !== undefined && c.user?.login === self));

/** The login behind the token, when it is a person's token. The Actions token has none. */
export async function tokenLogin(octokit: Octokit): Promise<string | undefined> {
  // App and installation tokens, like the one Actions provides, belong to no user: /user
  // answers 403, and Octokit logs that as if something were wrong. Since late 2026 the
  // Actions token ("ghs_" with two dots) looks like a JWT, so Octokit calls it "app".
  const auth = (
    typeof octokit.auth === "function" ? await octokit.auth().catch(() => undefined) : undefined
  ) as { tokenType?: string; token?: string } | undefined;
  const kind = auth?.tokenType;
  if (kind === "installation" || kind === "app" || auth?.token?.startsWith("ghs_"))
    return undefined;
  try {
    return (await octokit.users.getAuthenticated()).data.login;
  } catch {
    return undefined;
  }
}

/** Finds the one Diffcast comment on a PR (the first one that is ours), if there is one. */
export async function findComment(
  octokit: Octokit,
  owner: string,
  repo: string,
  pr: number,
  self?: string,
): Promise<PrComment | undefined> {
  for await (const page of octokit.paginate.iterator(octokit.issues.listComments, {
    owner,
    repo,
    issue_number: pr,
    per_page: 100,
  })) {
    const hit = page.data.find((c) => isOurs(c, self));
    if (hit) return { id: hit.id, url: hit.html_url, body: hit.body ?? "" };
  }
  return undefined;
}

/**
 * Removes secrets from text about to be posted. Each line of a secret counts too, and its
 * Markdown-escaped form, because a broken key can arrive split and escaped in an error.
 */
export function redact(text: string, secrets: string[]): string {
  const pieces = secrets
    .flatMap((s) => [s, ...s.split(/\s+/)])
    .filter((p) => p.length >= 8)
    .flatMap((p) => [p, p.replace(/([[\]|*_~\\])/g, "\\$1")])
    .sort((a, b) => b.length - a.length);
  let out = text;
  for (const p of new Set(pieces)) out = out.replaceAll(p, "[secret removed]");
  return out;
}

const statusOf = (err: unknown) => (err as { status?: number }).status;

/** Keeps a single Diffcast comment per PR: edits it if it exists, otherwise creates it. */
export class StatusComment {
  private readonly octokit: Octokit;
  private readonly owner: string;
  private readonly repo: string;
  private readonly pr: number;
  private readonly secrets: string[];
  private current: PrComment | undefined;
  private content = "";
  private loadedOk = false;

  constructor(octokit: Octokit, owner: string, repo: string, pr: number, secrets: string[] = []) {
    this.octokit = octokit;
    this.owner = owner;
    this.repo = repo;
    this.pr = pr;
    this.secrets = secrets;
  }

  /** Loads the existing comment so earlier content stays visible during a new run. */
  async load(): Promise<void> {
    const self = await tokenLogin(this.octokit);
    this.current = await findComment(this.octokit, this.owner, this.repo, this.pr, self);
    if (this.current) this.content = existingContent(this.current.body);
    this.loadedOk = true;
  }

  /**
   * Whether the PR's comments were read. Until they are, writing could add a second
   * Diffcast comment next to the real one.
   */
  get loaded(): boolean {
    return this.loadedOk;
  }

  get url(): string | undefined {
    return this.current?.url;
  }

  /** What the video already in the comment was made from (see fingerprint()), if any. */
  get videoFingerprint(): string | undefined {
    return markedFingerprint(this.content);
  }

  async status(status: string): Promise<void> {
    await this.write({ status, content: this.content });
  }

  async publish(content: string, status = ""): Promise<void> {
    this.content = content;
    await this.write({ status, content });
  }

  private async write(parts: CommentParts): Promise<void> {
    const body = redact(renderComment(parts), this.secrets);
    if (this.current) {
      try {
        const { data } = await this.octokit.issues.updateComment({
          owner: this.owner,
          repo: this.repo,
          comment_id: this.current.id,
          body,
        });
        this.current = { id: data.id, url: data.html_url, body };
        return;
      } catch (err) {
        // Someone deleted it during the run. Start a new one rather than give up.
        if (statusOf(err) !== 404) throw err;
        this.current = undefined;
      }
    }
    {
      const { data } = await this.octokit.issues.createComment({
        owner: this.owner,
        repo: this.repo,
        issue_number: this.pr,
        body,
      });
      this.current = { id: data.id, url: data.html_url, body };
    }
  }
}
