# Diffcast: every pull request gets a 60-second video walkthrough

> **Kickoff prompt (paste into Claude Code, opened in this folder):**
> Read CLAUDE.md and PROJECT.md fully. First, check the competition listed in PROJECT.md and write docs/COMPETITION.md. If something already does exactly this well, stop and tell me. Otherwise, set up the private repo and CI as CLAUDE.md says, turn the v1 scope into GitHub issues, and do the risk spikes first. If a spike shows the idea can't work well, stop and tell me. If not, build v1 issue by issue, following every rule. When v1 is done, give me a short report.

## The idea

Diffcast is a GitHub Action. When a pull request opens, or someone comments `/diffcast`, it reads the PR and makes a 60-second narrated video:
- what changed;
- why;
- how it works;
- what's risky;
- how to test it.

The video shows animated, highlighted code diffs, and screen recordings of the changed pages if there's a preview deployment. Diffcast posts the video on the PR with a GIF preview.

It runs in the user's own CI, so their code never leaves except to the AI provider, with their own key.

## Who it's for and the pain

Teams that review code asynchronously, open-source maintainers, and developers explaining changes to managers or clients. Reading a big diff takes a lot of effort, and recording a Loom by hand for every PR doesn't happen.

## The hook (one tweet)

"Every pull request gets a 60-second video walkthrough, made automatically by a GitHub Action. Free and open source."

## Competition (check first and write docs/COMPETITION.md)

These need checking:
- CodeRabbit (text walkthroughs and diagrams)
- Graphite
- GitHub Copilot PR summaries (text)
- Loom (manual)
- Remotion's GitHub Unwrapped
- any "PR to video" tool launched in 2026

**Our angle:** video with a voice, running in your own Actions, free and open source.

## v1 scope

1. **Triggers:** a PR opened or updated with the label `diffcast` (opt-in), or a `/diffcast` comment.
2. **Context.** The PR title and body, the linked issue, the diff, commit messages, a limited amount of surrounding code and CI status. Skip lockfiles, generated files and vendored code, and rank the hunks by importance.
3. **Script.** The AI writes a scene list in JSON, checked with Zod: scene type, code ranges to show, narration text and duration. Every claim in the narration must point to a diff hunk; no invented claims.
4. **Visuals.**
   - Animated code diff scenes (Shiki highlighting, zoom on changed lines, smooth transitions).
   - A file tree overview.
   - An optional simple diagram (Mermaid to SVG).
   - An optional UI before and after: if a preview URL exists (Vercel or Netlify), record the changed pages (reuse Takeone's recorder later).
5. **Narration.** Free, local text-to-speech by default: Kokoro or Piper, running on the CPU. Optionally a paid voice with the user's key. Burned-in captions.
6. **Render.** Remotion inside the Action (or an FFmpeg pipeline). 1080p MP4, plus a 6-second GIF preview.
7. **Publish.**
   - Upload the video as a workflow artifact, plus storage the user configures (a release asset, a media branch, or R2 or S3).
   - Post a PR comment with the GIF preview, the link, a short text summary and chapters.
   - Update the same comment on new pushes instead of spamming new ones.

## Not in v1

Release and changelog videos (v2), hosted dashboards, GitLab support, and languages other than English.

## Stack (suggested; check current docs)

- **Action:** a TypeScript GitHub Action on Node 20, using Octokit.
- **AI:** the Vercel AI SDK. Claude by default, with a Gemini free-tier option.
- **Rendering:** Remotion (check its license and state it in the README) and FFmpeg.
- **Code display:** Shiki.
- **Voice:** Kokoro text-to-speech (check how to run it in Node or with ONNX).
- **Shared code:** the renderer can become a package shared with Takeone later. Don't block v1 on it.

## Hard parts (spike these first)

1. **Runner time:** render a 60-second video in under 5 minutes on a free `ubuntu-latest` runner. Measure it, and cache the Remotion bundle and browser.
2. **Accuracy:** build an eval set of 20 real PRs from public repos and grade each video for accuracy and clarity. No invented claims.
3. **Voice quality:** free local text-to-speech must sound acceptable.

## States and edge cases

- A huge PR (summarise and pick the important parts).
- Docs-only or lockfile-only PRs (skip, or post a short text summary).
- Binary changes.
- Pull requests from forks (secrets aren't available; explain this).
- A rendering failure (post a text summary and the error, never fail silently).
- Private repos (never upload to a public host unless the user configures it).

## Security

- Least-privilege permissions: `contents: read`, `pull-requests: write`.
- Document why `pull_request_target` with untrusted code is dangerous, and never run fork code with secrets.
- The user's code only goes to the AI provider they configured.

## Performance budgets

- Under 5 minutes from trigger to comment for a typical PR on a free runner.
- The video is under 25 MB.

## Launch kit (drafts only, in docs/launch/)

- A demo repo with sample PRs and their videos.
- A Show HN post.
- Posts for X and LinkedIn.
- A GitHub Marketplace listing draft.

## Definition of done

- Average of at least 4 out of 5 for accuracy and clarity on the 20-PR eval set.
- Budgets met.
- The comment shows the GIF preview and updates on new pushes.
- Example workflow and docs written.
- Tests pass.
- docs/STATUS.md current.

## Suggested v1 issues (in order)

1. Repo, CI, checks and `scripts/merge`.
2. Spike: render time on a free runner.
3. Spike: script accuracy on 5 PRs.
4. Action skeleton, triggers and permissions.
5. Context gathering and hunk ranking.
6. Script generation (Zod, every claim tied to a hunk).
7. Diff scenes and file tree.
8. Text-to-speech narration and captions.
9. Render pipeline and GIF preview.
10. Publish and update the PR comment.
11. 20-PR eval harness.
12. Docs, demo repo and launch kit drafts.
