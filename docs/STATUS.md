# Status

Updated 2026-12-24. **v1 is built, and a review round is waiting to merge.** It has not run with a real API key yet.

## Waiting to merge

GitHub Actions stopped starting jobs on this account: "recent account payments have failed or your spending limit needs to be increased". No PR can pass its checks until that is fixed, and nothing merges without them. All of these pass typecheck, lint and tests locally, and together (275 tests, no conflicts).

Merge in this order with `scripts/merge <n>`. #32, #34 and #38 are stacked: each sits on the one before it, and GitHub points it at `main` once that one is merged.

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

Where these came from: two independent reviews of the v1 code found 24 problems, and I found the key leak. Each fix has a test that fails on the old code. `node eval/recheck.ts` re-checks the 20 eval scripts with the stricter rules: nothing flagged.

## Definition of done

|                                           | Target          | Result                                                                                      |
| ----------------------------------------- | --------------- | ------------------------------------------------------------------------------------------- |
| Accuracy, 20 real PRs                     | at least 4 / 5  | **4.95** ([eval](eval/README.md))                                                           |
| Clarity, 20 real PRs                      | at least 4 / 5  | **4.10**                                                                                    |
| Trigger to comment, free runner           | under 5 minutes | **about 2:40**: 127 to 142 s measured, plus 20 to 50 s for the AI call                      |
| Video size                                | under 25 MB     | **2.6 to 4.3 MB**                                                                           |
| GIF in the comment, updated on new pushes | yes             | Posted and updated in the same comment (PR #23). Not yet seen by eye in a signed-in browser |
| Example workflow and docs                 | yes             | `examples/diffcast.yml`, `README.md`                                                        |
| Tests pass                                | yes             | 171 on `main`; 275 with the PRs above                                                       |

## Not done

- A run with the real Claude or Gemini API. The scripts so far were written by the same model through the local `claude` CLI.
- A run with a real ElevenLabs key. Its request format was checked against the live service with a fake key.
- An eval with Gemini, and a new full eval after the stricter checks (the recheck above stands in for it).

## Risks

- **Actions is blocked by billing**, so none of the fixes above has run on GitHub's runners. Cancelling a real run (#34) and the shared cache (#38) are only tested locally and against GitHub's docs.
- **The API path is untested live.** One bug there (a schema Claude rejects) was found only by looking at the request. There may be another.
- **The voice has not been judged by a person.** A speech recognizer understands it (1.3% of characters misheard), which says nothing about how pleasant it is.
- **No inline player by default.** Without `upload-token`, reviewers get a GIF that links to an MP4 download.
- **Permissions.** The GIF needs `contents: write`. `storage: artifact` works with `contents: read`.
- **The eval set was used twice**, so its score is slightly flattering.
- **A GPL component.** Kokoro's phonemizer contains eSpeak NG (GPL-3.0), and FFmpeg is GPL too. Diffcast ships neither, only downloads them. Worth a proper look before commercial use.
- **ElevenLabs' built-in voices end on 2026-12-31**, so a paid voice needs a voice ID you pick. OpenAI's speech models end on 2027-01-06, which is why they are not offered.
- **A crowded field**: more than ten PR-to-video tools appeared in 2026 (`COMPETITION.md`).

## What Ezra must do

1. **Fix GitHub billing** (Settings → Billing and plans): a failed payment or a spending limit. Then re-run the failed checks on the PRs above and merge them in order.
2. **Pick the name.** `diffcast` is taken on npm by a dead tool with the same idea. Nothing needs npm, so keeping it is possible.
3. **Add an API key**: a repository secret `ANTHROPIC_API_KEY` from https://console.anthropic.com/settings/keys (about $0.10 to $0.30 a video), or `GOOGLE_GENERATIVE_AI_API_KEY` from https://aistudio.google.com/apikey (free tier). Then label any PR `diffcast`. This is the last real test.
4. **Watch and listen** to the videos on [demo PR #3](https://github.com/EzraBuild/diffcast-demo/pull/3). Is the voice good enough? Does the GIF show in the comment?
5. **Decide about launching**: `docs/launch/README.md` has the steps.
