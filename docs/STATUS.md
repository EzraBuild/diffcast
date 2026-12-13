# Status

Updated 2026-12-13.

## Done

- Competition review: `docs/COMPETITION.md`. Nothing does exactly this well; build.
- Private repo, `v1` milestone and 13 issues in build order.
- CI (typecheck, lint, format, tests) and `scripts/merge`.
- Spike #2, render time: go. 57 s for a 60-second 1080p narrated video on a free 2-core runner; video 2.4 MB, GIF 0.6 MB. See `docs/spikes/render-time.md`. A render benchmark now runs on every rendering PR and fails on budget breaks.

## Not done

- Everything else in the `v1` milestone.

## Risks

- Diffcast needs `contents: write` to store previews in a hidden git ref (the Actions token can't upload comment attachments). `storage: artifact` keeps `contents: read` but has no GIF.
- The space is crowded (10+ PR-to-video tools in 2026). Our edge is: runs in your own CI, free for any team size, no storage to set up, grounded narration, 60 seconds.

## What Ezra must do

- Open the test comment on PR #15 while signed in and check the GIF shows (private-repo previews). I can't sign in to GitHub in the browser for you.
- Listen to the sample video (artifact `render-benchmark` on the latest "Render benchmark" run) and say if the voice is acceptable.
