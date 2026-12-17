# Status

Updated 2026-12-17. **v1 is built.** It has not run with a real API key yet.

## Definition of done

|                                           | Target          | Result                                                                                      |
| ----------------------------------------- | --------------- | ------------------------------------------------------------------------------------------- |
| Accuracy, 20 real PRs                     | at least 4 / 5  | **4.95** ([eval](eval/README.md))                                                           |
| Clarity, 20 real PRs                      | at least 4 / 5  | **4.10**                                                                                    |
| Trigger to comment, free runner           | under 5 minutes | **about 2:40**: 127 to 142 s measured, plus 20 to 50 s for the AI call                      |
| Video size                                | under 25 MB     | **2.6 to 4.3 MB**                                                                           |
| GIF in the comment, updated on new pushes | yes             | Posted and updated in the same comment (PR #23). Not yet seen by eye in a signed-in browser |
| Example workflow and docs                 | yes             | `examples/diffcast.yml`, `README.md`                                                        |
| Tests pass                                | yes             | 171 unit and end-to-end tests in CI                                                         |

## Done

All 13 issues of the `v1` milestone, plus:

- A private demo repo, [EzraBuild/diffcast-demo](https://github.com/EzraBuild/diffcast-demo), with three videos and one text note.
- Launch drafts in `docs/launch/`. Nothing has been posted or published.

## Not done

- A run with the real Claude or Gemini API. The scripts so far were written by the same model through the local `claude` CLI. Requests to both APIs are tested, but not against the live services.
- An eval with Gemini.
- A paid voice with the user's own key.

## Risks

- **The API path is untested live.** One bug there (a schema Claude rejects) was found only by looking at the request. There may be another.
- **The voice has not been judged by a person.** A speech recognizer understands it (1.3% of characters misheard), which says nothing about how pleasant it is.
- **No inline player by default.** GitHub only allows it for uploads made with a person's token. Without `upload-token`, reviewers get a GIF that links to an MP4 download.
- **Permissions.** The GIF needs `contents: write`, more than the `contents: read` in the brief, because the Actions token can't upload images any other way. `storage: artifact` avoids it.
- **The eval set was used twice**, before and after two small fixes, so its score is slightly flattering.
- **A GPL component.** Kokoro's phonemizer contains eSpeak NG (GPL-3.0), and FFmpeg is GPL too. Diffcast ships neither, only downloads them, and the README says so. Worth a proper look before any commercial use.
- **A crowded field**: more than ten PR-to-video tools appeared in 2026 (`COMPETITION.md`).

## What Ezra must do

1. **Pick the name.** `diffcast` is taken on npm by a dead tool with the same idea, and two other small projects use it. Nothing needs npm, so keeping it is possible.
2. **Add an API key**: a repository secret `ANTHROPIC_API_KEY` from https://console.anthropic.com/settings/keys (about $0.10 to $0.30 a video), or `GOOGLE_GENERATIVE_AI_API_KEY` from https://aistudio.google.com/apikey (free tier). Then label any PR `diffcast`. This is the last real test.
3. **Watch and listen** to the videos on [demo PR #3](https://github.com/EzraBuild/diffcast-demo/pull/3). Is the voice good enough? Does the GIF show in the comment?
4. **Decide about launching**: `docs/launch/README.md` has the steps.
