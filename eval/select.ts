/**
 * Picks the eval PRs by rule, so nobody can pick flattering ones: in each repository, the
 * newest merged PR by a person that changes 20 to 1,500 lines of source and is not mostly
 * lockfiles. One entry asks for a huge PR instead (over 1,500 lines).
 *
 *   node eval/select.ts > eval/prs.json
 *
 * None of these repositories were used while writing the prompt or the checks.
 */

import { localOctokit } from "../scripts/script.ts";
import { gatherContext } from "../src/context/github.ts";

const REPOS: Array<[repo: string, want: "normal" | "huge"]> = [
  ["fastapi/fastapi", "normal"],
  ["django/django", "normal"],
  ["psf/black", "normal"],
  ["home-assistant/core", "normal"],
  ["rails/rails", "normal"],
  ["laravel/framework", "normal"],
  ["spring-projects/spring-boot", "normal"],
  ["dotnet/aspnetcore", "normal"],
  ["hashicorp/terraform", "normal"],
  ["grafana/grafana", "normal"],
  ["cli/cli", "normal"],
  ["facebook/react", "normal"],
  ["vuejs/core", "normal"],
  ["sveltejs/svelte", "normal"],
  ["astral-sh/ruff", "normal"],
  ["tokio-rs/tokio", "normal"],
  ["redis/redis", "normal"],
  ["ktorio/ktor", "normal"],
  ["elixir-lang/elixir", "normal"],
  ["denoland/deno", "huge"],
];

const octokit = localOctokit();
const picked = [];
for (const [full, want] of REPOS) {
  const [owner = "", repo = ""] = full.split("/");
  let found = false;
  for (let page = 1; page <= 4 && !found; page++) {
    const { data } = await octokit.pulls.list({
      owner,
      repo,
      state: "closed",
      sort: "updated",
      direction: "desc",
      per_page: 50,
      page,
    });
    for (const pr of data) {
      if (!pr.merged_at || pr.user?.type === "Bot" || /\[bot\]$/.test(pr.user?.login ?? ""))
        continue;
      const { data: full } = await octokit.pulls.get({ owner, repo, pull_number: pr.number });
      const size = full.additions + full.deletions;
      if (want === "huge" ? size < 1500 || size > 12_000 : size < 20 || size > 1500) continue;
      const ctx = await gatherContext(octokit, owner, repo, pr.number);
      const source = ctx.files.filter((f) => f.kind === "source" && !f.skipped);
      const lines = source.reduce((n, f) => n + f.additions + f.deletions, 0);
      if (ctx.shape !== want || lines < 10) continue;
      picked.push({ pr: `${owner}/${repo}#${pr.number}`, title: pr.title, lines: size });
      console.error(`${owner}/${repo}#${pr.number} ${size} lines: ${pr.title}`);
      found = true;
      break;
    }
  }
  if (!found) console.error(`${owner}/${repo}: nothing matched`);
}
console.log(JSON.stringify(picked, null, 2));
