# Launch kit

Drafts for the launch. None of them has been posted yet.

| File                               | For                        |
| ---------------------------------- | -------------------------- |
| [`show-hn.md`](show-hn.md)         | Hacker News                |
| [`x.md`](x.md)                     | X                          |
| [`linkedin.md`](linkedin.md)       | LinkedIn                   |
| [`marketplace.md`](marketplace.md) | GitHub Marketplace listing |

## Ready

- `EzraBuild/diffcast` is public, and `v1` (1.0.0) is released.
- The site is live at [ezrabuild.github.io/diffcast](https://ezrabuild.github.io/diffcast/), published from `site/` by the Site workflow. Link it from each post.
- [`EzraBuild/diffcast-demo`](https://github.com/EzraBuild/diffcast-demo) is public and has the example workflow. Its PRs #3, #4 and #5 have videos; #6 shows the text note for a docs-only PR.

## Before launch

1. Listen to a few videos and decide if the voice is good enough.
2. Add an `ANTHROPIC_API_KEY` secret and make one video with the real API, end to end.
3. Decide on the name (see `docs/STATUS.md`: `diffcast` is taken on npm, by a similar tool). A rename keeps working: GitHub redirects the old address. Tag again after it.
4. Publish to the Marketplace from the release page. It needs two-factor authentication and the Marketplace Developer Agreement, both on your account.
5. Upload a demo video to each post. GitHub, X and LinkedIn all take the MP4 as it is.

Every number in these drafts comes from `docs/eval/results.md`, `docs/eval/judge.md` and CI runs. Update them if those change.
