# Competition

Checked 2026-12-13. Sources are linked; facts come from each product's own README, docs or blog.

## Verdict

**Nothing already does exactly this well, so we build.** But the space is crowded: at least ten "PR to video" tools appeared in 2026. The idea alone is not the moat. These are:

1. **Runs entirely in your own Actions.** Your code goes only to the AI provider you configured. No vendor server, no vendor API key.
2. **Free for teams of any size.** MIT, and no Remotion. Remotion needs a paid Company License for any company with 4+ people that automates renders ($0.01 per render, $100/month minimum). Every Remotion-based Action quietly passes that bill to its users. We render with our own canvas and FFmpeg pipeline instead.
3. **Zero setup storage.** The video and GIF land in the PR comment without S3, GCS or a hosted player.
4. **Grounded narration.** Every sentence points to a diff hunk, and the script is rejected if it doesn't. Nobody else checks this.
5. **Short.** 60 seconds. The open-source tools make 2 to 5 minute videos.

The closest thing, `ambient-code/pull-reviews`, has the same shape (Action, Remotion, Kokoro fallback, updated comment) but is a stalled internal tool: no stars, no commits since April 2026, needs a GCS bucket, no GIF preview, no opt-in trigger, no grounding, and its README and workflow disagree on the storage it needs.

## The field

| Product                                                             | Form                           | Runs where                                            | Video                                                                  | Voice               | Open source                       | Price                                           | Notes                                                                                                                                             |
| ------------------------------------------------------------------- | ------------------------------ | ----------------------------------------------------- | ---------------------------------------------------------------------- | ------------------- | --------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| **CodeRabbit**                                                      | GitHub App                     | Their servers                                         | No. Text walkthrough, Mermaid sequence diagrams, "Change Stack" layers | No                  | No                                | Paid per seat                                   | The best text walkthrough. Not video.                                                                                                             |
| **Graphite** (now Cursor)                                           | Hosted reviewer                | Their servers                                         | No                                                                     | No                  | No                                | Team plan $40                                   | "Diamond" retired Oct 2025, now Graphite Agent. Review comments and chat.                                                                         |
| **GitHub Copilot PR summaries**                                     | Built in                       | GitHub                                                | No. Text, on request                                                   | No                  | No                                | Paid Copilot plans                              | Not automatic; not updated on new pushes.                                                                                                         |
| **Loom**                                                            | Manual recorder                | Loom                                                  | Yes, recorded by a person                                              | Your voice          | No                                | ~$24/user/mo for AI                             | The pain we remove. AI only summarises what you recorded.                                                                                         |
| **Remotion GitHub Unwrapped**                                       | Year-in-review site            | Remotion's Lambda                                     | Yes, per user per year                                                 | No                  | Source-available                  | Free                                            | Not about PRs. Shows Remotion's look, nothing more.                                                                                               |
| **ambient-code/pull-reviews**                                       | Reusable workflow + GitHub App | Your Actions                                          | Yes, 1080p, Remotion                                                   | OpenAI or Kokoro    | MIT (Remotion license applies)    | Free + your cloud bucket                        | Closest match. Stalled since Apr 2026, 0 stars, needs GCS, no GIF, triggers on every push.                                                        |
| **Scrimba Explain / PR TV**                                         | Action + hosted player         | Claude Code in your CI, explainer streamed to Scrimba | Interactive player on Scrimba; MP4 download is Pro                     | Scrimba's           | Action wrapper MIT; player closed | 5 explainers free (one-off), Pro 100/mo         | Strong product. Updated single comment with a link, no GIF. Code context leaves to Scrimba.                                                       |
| **PageBolt CI**                                                     | Action calling hosted API      | PageBolt + Anthropic                                  | Yes, browser recording of the preview site                             | Azure / OpenAI      | No                                | Action only on paid plans; 20-60 s caps by tier | Records the UI, not the diff.                                                                                                                     |
| **PR Video (prvideo.dev)**                                          | Action calling hosted API      | prvideo.dev (gets the diff and your GITHUB_TOKEN)     | Yes, 30-60 s, Remotion                                                 | Not stated          | Wrapper MIT                       | Waitlist, pricing TBA                           | Aimed at non-technical stakeholders. 0 stars.                                                                                                     |
| **Mainframe (pr.video)**                                            | Hosted GitHub connection       | Their servers                                         | Yes, narrated walkthrough                                              | Not stated          | No                                | "Try free"                                      | Aimed at reviewing agent-written PRs.                                                                                                             |
| **Augment SwipeReview**                                             | Inside Augment Code Review     | Their servers                                         | Yes, 15-60 s vertical video in their app                               | 6 AI personas       | No                                | Paid plans                                      | Announced 2026-04-01 with an AI soundtrack, "watch parties" and a "26 hours to 4 minutes" claim. Probably an April Fools post; treat as unproven. |
| **shipreel**                                                        | Agent skill (local)            | Your Mac                                              | Yes, ~2.5 min, captions, records the UI                                | macOS `say` / Piper | MIT                               | Free                                            | A GitHub Action is on its roadmap. Manual drag-and-drop upload.                                                                                   |
| **tldraw pr-walkthrough**                                           | Agent skill (local)            | Your machine                                          | Yes, 720p, Whisper subtitles                                           | Cloud TTS           | tldraw repo                       | Free                                            | Internal tool, built for tldraw.                                                                                                                  |
| **directionallyai/pr-video**                                        | Shell script + Claude Code     | Your machine                                          | Yes, 2-5 min, **silent**                                               | None                | No license                        | Free                                            | Posts with `gh pr comment --attach` (inline player).                                                                                              |
| **repo-video**, **pr-to-video** (HeyGen), **pr-walkthrough** skills | Agent skills                   | Your machine                                          | Yes                                                                    | Kokoro / varies     | Mixed                             | Free                                            | Local one-offs, not CI.                                                                                                                           |

## What we learned and will use

- **`gh` 2.99+ can attach video to a PR comment** (`--attach`, Sept 2026), which renders as an inline player. Limits: 10 MB video on Free plans, 100 MB on paid; GIF 10 MB. The docs name only OAuth and classic PAT tokens. Spike 1 tests whether the Actions `GITHUB_TOKEN` works. If it does, there is no storage to configure.
- **Single updated comment** with a status line (queued, rendering, done, failed with a reason) is what Scrimba does well. We'll do the same, plus the GIF.
- **Fork PRs:** Scrimba skips them by default; pull-reviews disables them. We do the same and say why in the comment.
- **Nobody grounds claims.** pull-reviews and prvideo.dev narrate freely from the diff. Our "every claim points to a hunk" check is a real difference and the thing to measure in the eval.

## Sources

- CodeRabbit walkthroughs: https://docs.coderabbit.ai/pr-reviews/walkthroughs
- Graphite Agent: https://graphite.com/blog/introducing-graphite-agent-and-pricing
- Copilot PR summaries: https://docs.github.com/en/copilot/how-tos/copilot-on-github/copilot-for-github-tasks/create-a-pr-summary
- Loom AI: https://www.atlassian.com/software/loom/ai
- GitHub Unwrapped: https://github.com/remotion-dev/github-unwrapped
- Remotion license FAQ and pricing: https://www.remotion.dev/docs/license/faq, https://www.remotion.dev/docs/license/pricing
- ambient-code/pull-reviews: https://github.com/ambient-code/pull-reviews
- Scrimba Explain: https://www.pullrequest.tv/, https://docs.scrimba.com/explain/pull-requests, https://github.com/scrimba/pr-explainer
- PageBolt CI: https://pagebolt.dev/blog/auto-generate-pr-demo-video, https://pagebolt.dev/pricing
- PR Video: https://prvideo.dev/, https://github.com/jmrobles/prvideo
- Mainframe: https://blog.mainfra.me/p/whats-new-github-integration-and
- Augment SwipeReview: https://augmentcode.com/blog/code-review-swipe-scroll
- shipreel: https://github.com/theBstar/shipreel
- tldraw pr-walkthrough: https://github.com/tldraw/tldraw/blob/main/skills/pr-walkthrough/SKILL.md
- directionallyai/pr-video: https://github.com/directionallyai/pr-video
- repo-video: https://github.com/Zubair-Elliot-17/repo-video
- gh `--attach`: https://docs.github.com/en/github-cli/github-cli/attaching-files-with-github-cli, https://github.blog/changelog/2026-09-01-github-cli-media-in-issues-pull-requests-and-comments

## Added 2026-12-17: the name

A name check found tools the first review missed. None changes the verdict, but the name is not free:

- **[szabadkai/diffcast](https://github.com/szabadkai/diffcast)**: "CLI that produces narrated demo videos from pull requests". Same name and the same niche. It starts your web app, records it in a browser and narrates with macOS `say` or Piper, so it shows the UI, not the diff, and runs on your machine, not in CI. 0 stars, no commits since April 2026, no license. It owns **`diffcast` on npm**.
- **[briancmoore/DiffCast](https://github.com/briancmoore/DiffCast)**: a VS Code extension that narrates AI code changes. 0 stars, July 2026.
- **[whynotartmoney/diffcast-co](https://github.com/whynotartmoney/diffcast-co)**: turns a GitHub compare link into an animated GIF. 1 star, October 2026.
- Older and unrelated: `mfitzp/diffcast` (screencasts from diffs, 56 stars) and `DeminYu98/DiffCast` (weather research, 148 stars).

"Diffcast" was not listed on the GitHub Marketplace on 2026-12-17.
