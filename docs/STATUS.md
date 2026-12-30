# Status

Updated 2026-12-30. **Version 1.3.2: built, reviewed, public and released as `v1`.** First run with a real AI API done: Gemini, on demo PR #4.

## First live run (2026-12-25, demo PR #4, Gemini)

- **It works end to end.** `gemini-3-flash-preview` wrote the script in 34 s (2 turns: the checks caught `NaN` cited from the wrong hunk, and the repair fixed it). All 7 sentences were spoken while it wrote, so speech took 0 s after the script, including a fresh voice model download. Render 15.8 s. The whole job took 78 s. The comment has the GIF, the MP4 (0:48, 2.3 MB), the transcript and "What to check".
- **Gemini was overloaded that day.** The default `gemini-3.8-flash` answered 503 "high demand" or took 52 s for a one-word reply, and Diffcast reported only "did not answer within 120 seconds". `gemini-3.7-flash` took 79 s; `gemini-3-flash-preview` 0.9 s.
- **The voice model was never cached on the demo.** Since June 2026 runs started by comments get read-only caches, so every video downloaded 326 MB.
- **After the 1.3.0 fixes**, on the default model: `gemini-3.8-flash` was still overloaded, `gemini-3.5-flash-lite` took over and wrote the script in 14 s, the voice model came from the cache, 5 of 5 sentences were spoken while it wrote, and the whole job took 57 s. A push with no code change kept the video in 14 s.

## Since 1.3.2 (on `main`, not released yet)

| PR   | What                                                                                                             | Measured                                                                                                                                           |
| ---- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| #113 | The log says when each turn's script began: `draft 1: 86.3 s (script began at 76.1 s), 918 tokens out, passed`   | Tells a thinking model from a busy one                                                                                                             |
| #115 | When the last model is overloaded, it is asked again after 5, 10 and 20 s before the run fails                   | In the eval, 10 of 28 Gemini tries failed with "high demand" at once, and the next try soon after worked. On demo PR #18 the retry saved the video |
| #116 | `eval/run.ts --write-only` and `--grade-only`: scripts are written in Actions, where the key is, and graded here | `gemini-3.5-flash-lite` graded on 19 eval PRs                                                                                                      |
| #118 | A 429 says which quota ran out and when it comes back, in Google's words                                         | Google's real 429 body, in the tests                                                                                                               |

**Gemini on the free tier, 2026-12-30.**

- `gemini-3.8-flash` allows 20 requests a day. In the eval it answered "high demand", or nothing for 120 s, then HTTP 429 with "Generate content requests per day limit exceeded on Free Tier", limit 20, retry in 18 h. It wrote no script, so it could not be graded.
- `gemini-3.5-flash-lite` answered 15 quick requests in a row. On the 19 eval PRs it scored 4.11 accuracy and 3.42 clarity; Claude scored 5.00 and 4.11 on the same 19. 86% of its statements are fully supported (Claude: 100%), the rest loose rather than false, and one is wrong. Its scripts are shorter (75 words against 127) and fast: 11 s on average ([details](eval/README.md#gemini-2026-12-30)).
- So the default order stays: `gemini-3.8-flash` first, lite as the backup.

**End to end on demo PR #18** (Diffcast at 1446ec7): `gemini-3.8-flash` wrote nothing for 75 s, lite took over, was overloaded once, was asked again after 5 s, and wrote the script. The 0:38 video, transcript and footer were right.

## 1.3.2

| PR   | What                                                                                                                                                    | Measured                                                                                                                                                                         |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #103 | A test step may use a number one away from a number in the PR, such as 1001 for a limit of 1000                                                         | On demo PR #17 that step cost a repair turn of about 70 s; the test fails on the old code                                                                                        |
| #105 | The log shows each turn: seconds, output tokens, and what the checks found                                                                              | Demo PR #17: "draft 1: 78.3 s, 811 tokens out, passed"                                                                                                                           |
| #107 | An overload that Gemini sends inside the stream is handled like an HTTP 503: the model gives way to its fallback, and the error names every model tried | On demo PR #17 both Gemini models answered that way, and the run ended with only Google's sentence. A test replays it through the real Gemini provider and fails on the old code |

**Cancelling works on GitHub** (demo PR #17, 2026-12-27). Cancelled by hand, the run got SIGINT and the comment went from "Writing the script" to "Stopped before the video was ready" within a second. A new push cancelled the run for the old one, and the newest run put its video in the same, single comment. A failed run keeps the last video, with the error above it.

**Gemini was slow or busy all day.** `gemini-3.8-flash` wrote nothing within 75 s in 3 of 4 runs; when it answered, it took about 70 s a turn. `gemini-3.5-flash-lite` then answered "high demand" in 2 of 3 runs, so those runs made no video. When it worked, it wrote the script in about 3 s.

## 1.3.1

| PR  | What                                                                                                                                | Measured                                                                                                               |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| #88 | A warm run says whether it really saves the voice model: already cached, saved next, or not from this branch                        | On a demo branch with the model cached: "from the cache… Nothing new to save", and the save step was skipped           |
| #91 | `eval/run.ts --out <folder>` grades another writer without touching Claude's results                                                | Ready for Gemini; needs a key in `.env.local`                                                                          |
| #93 | The comment footer names a backup model once, with the reason next to it                                                            | Test in `test/publish.test.ts`                                                                                         |
| #97 | A step that fits any PR, such as "Run the test suite to verify all checks pass", gets a repair turn, and is cut if it stays generic | Catches the sentence the backup model wrote on demo PR #4; flags none of the 345 sentences in Claude's 20 eval scripts |

The GIF in the demo PR #4 comment loads: GitHub's own HTML of that comment, opened in Chrome, shows it at 800×450. That comment also showed the backup model's weak spot, a chapter that says only "Run the test suite to verify all checks pass", which #97 now catches. The Gemini eval will show what else differs.

## 1.3.0

| PR  | What                                                                                                                                                                                 | Measured                                                                                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| #78 | A model that is overloaded or rate limited gives way to `fallback-model` (for Gemini, `gemini-3.5-flash-lite` by default), and the comment says which model wrote the script and why | On the demo, 3.8 answered 503 and the fallback wrote the script in 14 s. Before, the run failed after 120 s with "did not answer"           |
| #78 | A time-out names the provider's last answer, such as "HTTP 503: This model is currently experiencing high demand"                                                                    | Tested with a stubbed provider                                                                                                              |
| #80 | A model that sends nothing usable for 75 s gives way too                                                                                                                             | The AI library's own first-chunk timer counts the model's hidden thinking as output, so it never fired; a test fails on the old code        |
| #80 | No "GET /user - 403" line in the log                                                                                                                                                 | GitHub's Actions token changed shape, and the auth library now calls it an app token                                                        |
| #82 | The Chinese, Japanese and Korean font download retries twice when the server fails for a moment                                                                                      | One HTTP 503 from GitHub's file server failed a benchmark run                                                                               |
| #84 | The voice model stays cached: a weekly run, or pressing "Run workflow" once, saves it                                                                                                | Saved 287 MB in 2.3 s; the next video restored it. Comment-started runs can't save caches since June 2026, so every video downloaded 326 MB |

## 1.2.0

| PR  | What                                                                                              | Measured                                                                                                                                                                                                                 |
| --- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #66 | The AI's answer streams, and the free voice speaks finished sentences while it writes the rest    | 13.2 s saved on GitHub's runner: 20.2 s of speech after the script became 6.7 s, with a stand-in model streaming the real ripgrep#3627 script at 200 characters a second (`scripts/early-bench.ts`)                      |
| #68 | Chinese, Japanese and Korean text in code, file names and titles draws as glyphs instead of boxes | GitHub's runner has no CJK font: the pinned Noto font downloads in 0.4 to 1 s and draws all 32 sample characters; emoji already drew (`scripts/cjk-check.ts` in the Render benchmark job). Latin text is pixel-identical |
| #70 | The PR comment has the transcript: each chapter with what the voice says                          | For reviewers who can't hear the video or would rather read. Generated text still can't add mentions, links or HTML (tested through GFM)                                                                                 |

## 1.1.0

| PR  | What                                                                  | Measured                                                                                                                       |
| --- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| #56 | Frames drawn in 2 threads, and no extra 8 MB copy per frame           | Render 26% faster on a real video: 27.4 and 26.6 s before, 20.2 and 19.8 s after, old and new run in turn on one GitHub runner |
| #56 | The voice library no longer hides errors                              | Its phonemizer turned any unhandled error into exit code 7 with no message; now Node reports the error                         |
| #58 | The preview and the voice are prepared while the AI writes the script | Saves the voice load (up to 2.7 s) and the preview capture (10 to 40 s when a PR has one)                                      |
| #60 | A push that changes no code keeps the video                           | No AI call (about $0.10 to $0.30) and no rendering for merges from main, reworded commits or re-runs                           |
| #62 | Job summary on the run's page                                         | Result, comment link, and seconds per step                                                                                     |

Speech (about 20 s) was the longest step after the AI call. Its runtime already uses every core, and running it in two threads crashed, so #66 moved most of it into the AI call instead.

## Site

[ezrabuild.github.io/diffcast](https://ezrabuild.github.io/diffcast/): one page with the real video and PR comment, the measured accuracy, setup, security and cost. It is plain HTML and CSS in `site/`, published to GitHub Pages by `.github/workflows/pages.yml` when `site/` changes on `main`. Checked at 1440, 1024 and 390 px, in both themes, with no console errors (`docs/screenshots/site-*.png`).

## Review round (merged)

Two independent reviews of the v1 code found 24 problems, and I found a key leak. All are fixed, each with a test that fails on the old code. `node eval/recheck.ts` re-checks the 20 eval scripts with the stricter rules: nothing flagged.

| PR  | What                                                                                          |
| --- | --------------------------------------------------------------------------------------------- |
| #28 | Optional paid voice with your own ElevenLabs key (scope item 5 of the brief)                  |
| #30 | Renamed `.env` files and pasted keys no longer reach the model                                |
| #32 | The PR comment: no key leak, no planted comment, no injected links or mentions, no duplicates |
| #34 | Cancelled, timed-out or hung runs no longer leave the comment stuck                           |
| #36 | The preview browser stays on the deployment, and finds real pages                             |
| #38 | One shared model cache, GitHub Enterprise hosts, a linear regex                               |
| #40 | Real code no longer dropped as "generated" or "docs"; true file counts on big PRs             |
| #42 | Usable scripts are never thrown away; fewer invented numbers and names get through            |
| #44 | Correct line labels and function names; no text collisions or diagram overlaps                |

## Definition of done

|                                           | Target          | Result                                                                                                 |
| ----------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------ |
| Accuracy, 20 real PRs                     | at least 4 / 5  | **4.95** ([eval](eval/README.md))                                                                      |
| Clarity, 20 real PRs                      | at least 4 / 5  | **4.10**                                                                                               |
| Trigger to comment, free runner           | under 5 minutes | **about 2:40** at most: 81 to 142 s measured (81 s on the 1.0.0 code), plus 20 to 50 s for the AI call |
| Video size                                | under 25 MB     | **2.6 to 4.3 MB**                                                                                      |
| GIF in the comment, updated on new pushes | yes             | Posted and updated in the same comment (PR #23). GitHub's HTML of the demo comment shows it (800×450)  |
| Example workflow and docs                 | yes             | `examples/diffcast.yml`, `README.md`                                                                   |
| Tests pass                                | yes             | 355 unit and end-to-end tests in CI                                                                    |

## Not done

- A run with the real Claude API. Gemini ran live on demo PR #4; Claude's scripts so far came through the local `claude` CLI.
- A run with a real ElevenLabs key. Its request format was checked against the live service with a fake key.
- An eval of `gemini-3.8-flash`: its free tier allows 20 requests a day, and it was overloaded when tried. And a new full eval after the stricter checks (the recheck above stands in for it).

## Risks

- **Claude's API path is untested live.** Gemini's ran on the demo. One bug on Claude's path (a schema Claude rejects) was found only by looking at the request. There may be another.
- **Gemini's free tier is tight.** `gemini-3.8-flash` allows 20 requests a day, and was overloaded for most of 2026-12-27 and 2026-12-30: silent for 75 s, or "high demand". Its backup then writes the script. Since #115 a short overload of the backup no longer ends the run, but a long one still does.
- **The Gemini backup is weaker than Claude.** On 19 eval PRs `gemini-3.5-flash-lite` scored 4.11 accuracy and 3.42 clarity, against 5.00 and 4.11 for Claude, with one wrong statement. The comment names the model that wrote the script.
- **The voice has not been judged by a person.** A speech recognizer understands it (1.3% of characters misheard), which says nothing about how pleasant it is.
- **No inline player by default.** Without `upload-token`, reviewers get a GIF that links to an MP4 download.
- **Permissions.** The GIF needs `contents: write`. `storage: artifact` works with `contents: read`.
- **The eval set was used twice**, so its score is slightly flattering.
- **One eval PR is gone.** psf/black#5837 was deleted on GitHub (404), so the eval can re-read only 19 of its 20 PRs. Claude's saved script for it stays in the results; Gemini was compared with Claude on the same 19.
- **A GPL component.** Kokoro's phonemizer contains eSpeak NG (GPL-3.0), and FFmpeg is GPL too. Diffcast ships neither, only downloads them. Worth a proper look before commercial use.
- **ElevenLabs' built-in voices end on 2026-12-31**, so a paid voice needs a voice ID you pick. OpenAI's speech models end on 2027-01-06, which is why they are not offered.
- **A crowded field**: more than ten PR-to-video tools appeared in 2026 (`COMPETITION.md`).

## What Ezra must do

1. **Pick the name.** `diffcast` is taken on npm by a dead tool with the same idea. Nothing needs npm, so keeping it is possible.
2. **Test Claude**: add a repository secret `ANTHROPIC_API_KEY` to the demo repo, from https://console.anthropic.com/settings/keys (about $0.10 to $0.30 a video), and comment `/diffcast` on a demo PR. Gemini already ran live.
3. **Rotate the demo's Gemini key** (`GOOGLE_GENERATIVE_AI_API_KEY`) at https://aistudio.google.com/apikey, as planned. Put the new key in the demo repo's secrets. The Gemini eval now runs there, so `.env.local` is not needed.
4. **Watch and listen** to the videos on [demo PR #4](https://github.com/EzraBuild/diffcast-demo/pull/4). Is the voice good enough?
5. **Decide about launching**: `docs/launch/README.md` has the steps.
