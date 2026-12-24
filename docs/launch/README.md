# Launch kit

Drafts. Nothing here has been posted, and nothing goes out until Ezra says so.

| File                               | For                        |
| ---------------------------------- | -------------------------- |
| [`show-hn.md`](show-hn.md)         | Hacker News                |
| [`x.md`](x.md)                     | X                          |
| [`linkedin.md`](linkedin.md)       | LinkedIn                   |
| [`marketplace.md`](marketplace.md) | GitHub Marketplace listing |

## Before launch

1. Listen to a few videos and decide if the voice is good enough.
2. Add an `ANTHROPIC_API_KEY` secret and make one video with the real API, end to end.
3. Decide on the name (see `docs/STATUS.md`: `diffcast` is taken on npm, by a similar tool). Then tag `v1`. (`EzraBuild/diffcast` is already public.)
4. Add `examples/diffcast.yml` to [`EzraBuild/diffcast-demo`](https://github.com/EzraBuild/diffcast-demo) and make it public. Its PRs #3, #4 and #5 have videos; #6 shows the text note for a docs-only PR.
5. Publish to the Marketplace from the release page (the repo must be public and have one `action.yml` at its root).
6. Upload a demo video to each post. GitHub, X and LinkedIn all take the MP4 as it is.

Every number in these drafts comes from `docs/eval/results.md`, `docs/eval/judge.md` and CI runs. Update them if those change.
