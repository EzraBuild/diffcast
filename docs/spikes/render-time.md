# Spike: render time on a free runner (#2)

Date: 2026-12-13. Verdict: **go.** A 60-second 1080p narrated video takes about 1 minute to make on a free 2-core runner.

## What was measured

`spikes/render-time.ts` makes a 62-second sample: 5 scenes, 153 words of narration, highlighted code diffs with zoom and crossfades, burned-in captions. It runs Kokoro on the CPU, draws every frame with `@napi-rs/canvas`, pipes raw frames into FFmpeg (H.264 + AAC), then makes a 6-second GIF.

Runner: `ubuntu-latest` for a private repo, which is 2 vCPUs and 7 GB RAM. Public repos get 4 vCPUs, so these numbers are the slow case.

| Step                           | Kokoro fp32 | Kokoro q8 |
| ------------------------------ | ----------- | --------- |
| `pnpm install` (store cached)  | 10 s        | 10 s      |
| Model load (cached)            | 2.3 s       | 1.8 s     |
| Text-to-speech, 62 s of audio  | **20.1 s**  | 55.4 s    |
| Draw + encode 1,860 frames     | 33.5 s      | 51.7 s    |
| of which drawing only          | 1.6 s       | 2.8 s     |
| GIF                            | 0.7 s       | 0.9 s     |
| **Total**                      | **57 s**    | 110 s     |
| Video size                     | 2.4 MB      | 2.4 MB    |
| GIF size (800 px, 12 fps, 6 s) | 0.6 MB      | 0.6 MB    |

Encoder benchmark on the runner: the frame pipe alone moves 150 to 270 fps; x264 `veryfast` at 1080p encodes 59 to 87 fps. Encoding, not drawing, is the bottleneck. (On Windows the pipe is only 54 fps, so local renders are slower than CI.)

## Decisions

- **No Remotion.** Its license makes any company of 4+ people buy an Automators license for CI renders. Our own canvas + FFmpeg pipeline is fast enough and MIT-clean.
- **Kokoro fp32, not q8.** fp32 is 2.7x faster on the runner CPU. The model is 326 MB, downloaded once and cached with `actions/cache` (keyed on model version).
- **FFmpeg from `ffmpeg-static`** (6.1.1), because the runner image has no FFmpeg. Override with `DIFFCAST_FFMPEG`.
- **Budget estimate for a typical PR:** runner start and checkout 20 s, install 10 s, context 5 s, script 20 to 50 s, TTS 20 s, render 35 to 50 s, publish 5 s. About 2 to 3 minutes against a 5-minute budget. Video about 2.5 MB against 25 MB.

## Publishing the preview: what works

| Method                                                                                                      | Result                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| User attachments (`gh pr comment --attach`, the inline video player) with the Actions `GITHUB_TOKEN`        | **Refused** (404), with `contents: read` and with `contents: write`. Needs a user OAuth token or classic PAT.                                                           |
| Hidden git ref `refs/diffcast/pr-N` (blob + tree + commit via the Git Data API), image linked by commit SHA | **Works** with `contents: write`. Clones don't fetch `refs/diffcast/*`, so the repo doesn't get heavier to clone. Anonymous requests to a private repo's media get 404. |

So v1 publishes the GIF and MP4 to a hidden ref by default. That needs `contents: write` on the Diffcast job. A `storage: artifact` mode keeps `contents: read` and posts a text comment with an artifact link instead. An optional user token unlocks the inline player.

Still to confirm by eye: that the GIF shows in a **private** repo's comment for a signed-in reviewer. GitHub leaves the image URL unproxied (checked in the rendered HTML), which is how images in private READMEs load. The test comment is on PR #15.

## Voice

`af_heart` (Kokoro's grade-A voice) at speed 1.0, about 2.6 words per second. Kokoro's male voices grade C+ or lower, so the default stays `af_heart`. I can't listen to audio, so I could not judge the voice by ear; the sample MP4 is in the `spike-fp32` artifact of the "Render benchmark" run for Ezra to hear. Issue #8 adds a measurable check (speech-to-text round trip) and code-name pronunciation fixes.
