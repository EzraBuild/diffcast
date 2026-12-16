import type { Octokit } from "@octokit/rest";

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

/** Finds the one Diffcast comment on a PR (the first with the marker), if there is one. */
export async function findComment(
  octokit: Octokit,
  owner: string,
  repo: string,
  pr: number,
): Promise<PrComment | undefined> {
  for await (const page of octokit.paginate.iterator(octokit.issues.listComments, {
    owner,
    repo,
    issue_number: pr,
    per_page: 100,
  })) {
    const hit = page.data.find((c) => c.body?.includes(MARKER));
    if (hit) return { id: hit.id, url: hit.html_url, body: hit.body ?? "" };
  }
  return undefined;
}

/** Keeps a single Diffcast comment per PR: edits it if it exists, otherwise creates it. */
export class StatusComment {
  private readonly octokit: Octokit;
  private readonly owner: string;
  private readonly repo: string;
  private readonly pr: number;
  private current: PrComment | undefined;
  private content = "";

  constructor(octokit: Octokit, owner: string, repo: string, pr: number) {
    this.octokit = octokit;
    this.owner = owner;
    this.repo = repo;
    this.pr = pr;
  }

  /** Loads the existing comment so earlier content stays visible during a new run. */
  async load(): Promise<void> {
    this.current = await findComment(this.octokit, this.owner, this.repo, this.pr);
    if (this.current) this.content = existingContent(this.current.body);
  }

  get url(): string | undefined {
    return this.current?.url;
  }

  async status(status: string): Promise<void> {
    await this.write({ status, content: this.content });
  }

  async publish(content: string, status = ""): Promise<void> {
    this.content = content;
    await this.write({ status, content });
  }

  private async write(parts: CommentParts): Promise<void> {
    const body = renderComment(parts);
    if (this.current) {
      const { data } = await this.octokit.issues.updateComment({
        owner: this.owner,
        repo: this.repo,
        comment_id: this.current.id,
        body,
      });
      this.current = { id: data.id, url: data.html_url, body };
    } else {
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
