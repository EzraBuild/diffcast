# Status

Updated 2026-12-13.

## Done

- Competition review: `docs/COMPETITION.md`. Nothing does exactly this well; build.
- Private repo, `v1` milestone and 13 issues in build order.
- CI (typecheck, lint, format, tests) and `scripts/merge`.
- Spike #2, render time: go. 57 s for a 60-second 1080p narrated video on a free 2-core runner; video 2.4 MB, GIF 0.6 MB. See `docs/spikes/render-time.md`. A render benchmark now runs on every rendering PR and fails on budget breaks.
- Spike #3, script accuracy: go. Average accuracy 4.8, clarity 4.2 on 5 real PRs; the grounding checks caught every invented claim on the first pass. See `docs/spikes/accuracy.md`.

## Not done

- Everything else in the `v1` milestone.

## Risks

- Diffcast needs `contents: write` to store previews in a hidden git ref (the Actions token can't upload comment attachments). `storage: artifact` keeps `contents: read` but has no GIF.
- I graded spike #3 myself. The 20-PR eval (#12) adds an independent LLM judge.
- No API key on this machine yet, so evals use the local `claude` CLI. The Action itself calls the API with the user's key.
- The space is crowded (10+ PR-to-video tools in 2026). Our edge is: runs in your own CI, free for any team size, no storage to set up, grounded narration, 60 seconds.

## What Ezra must do

- Optional but useful: put `ANTHROPIC_API_KEY` (https://console.anthropic.com/settings/keys) and/or `GOOGLE_GENERATIVE_AI_API_KEY` (https://aistudio.google.com/apikey, free tier) in `.env.local`, so I can test the real API path locally and add the key as a repo secret for the end-to-end test.
- Open the test comment on PR #15 while signed in and check the GIF shows (private-repo previews). I can't sign in to GitHub in the browser for you.
- Listen to the sample video (artifact `render-benchmark` on the latest "Render benchmark" run) and say if the voice is acceptable.
