# Eval

Does the video tell the truth, and would a reviewer follow it? Target: at least 4 out of 5 for both.

| | Accuracy | Clarity | Statements fully supported |
|---|---|---|---|
| Baseline (18 of 20 graded) | 4.72 | 4.17 | 98.9% of 444 |
| **Final, all 20** | **4.95** | **4.10** | **99.6% of 499** |
| `gemini-3.5-flash-lite`, 19 of 20 | 4.11 | 3.42 | 86.1% of 323 |

- [`results.md`](results.md): the score of every PR, with links to its script and the judge's reasons.
- [`gemini-3.5-flash-lite/results.md`](gemini-3.5-flash-lite/results.md): the same for Gemini's backup model.
- [`judge.md`](judge.md): the test of the judge itself. It caught 18 of 18 planted mistakes.

## How it works

1. **The PRs are picked by rule** (`eval/select.ts`): the newest merged PR by a person, 20 to 1,500 lines, with real source changes, from 20 well-known repositories in 12 languages. One slot asks for a huge PR. None of these repositories were used to write the prompt or the checks.
2. **The writer** is the code the Action runs, with the default model (`claude-opus-5-5`).
3. **The judge** is a different model (`claude-sonnet-5-5`). It sees far more of the diff than the writer did and must rule on every statement the viewer hears or reads: supported, imprecise, unsupported or wrong.
4. **The judge is tested**: another model planted three subtle mistakes in each of six scripts that had passed (a condition turned around, the wrong function, too wide a scope). It caught all 18, and gave no doctored script a 4 or 5.
5. **I checked two scripts by hand** against the code, redis#16520 and deno#37096 (11,428 lines). I found no mistakes.

## What to keep in mind

- **The set is no longer fresh.** The baseline led to two fixes: deleted files stopped crowding out new code, and risks may no longer speculate about code the PR doesn't show. Both are general rules, but the final score is on the same 20 PRs. Use new PRs next time.
- **It grades scripts, not videos.** The voice is measured separately (`docs/spikes/render-time.md` and the voice check in CI).
- **The scripts came from the local Claude CLI**, not the API, because there was no API key. Same model and prompt, but the API path itself is only covered by unit tests.
- **Clarity is close to the target.** The usual complaint is one missing "why", often because the PR doesn't say. 60 seconds is short.

## Gemini (2026-12-30)

`gemini-3.5-flash-lite`, the backup when `gemini-3.8-flash` is busy, on the same PRs. psf/black#5837 has since been deleted, so 19 of 20. On those 19, Claude scored 5.00 and 4.11.

- **It is a fair backup, not a replacement.** 86% of its statements are fully supported, against 100% for Claude. The rest are imprecise: right in outline, loose in detail. One is wrong: on ruff#31934 it says a helper checks what the helper actually skips. Three PRs score below 4.
- **Its scripts are shorter**: 75 spoken words on average, against 127, so they say less about why.
- **It is fast**: 11 s per script on average. A turn's script began after 3.7 s (median; 0.7 to 13 s).
- **`gemini-3.8-flash` could not be graded.** On the free tier Google allows it 20 requests a day. In the run it answered "high demand" or nothing at all, then used up those 20 requests, and wrote no script.
- **Overloads were short.** Over three runs, 10 of 28 tries failed with "high demand", each at once, with no retry. Each time, the next PR was written within about 20 s. That led to #114: Diffcast now asks the last model again after 5, 10 and 20 s.

Rerun with `node eval/run.ts --fresh` (about 15 minutes), then `node eval/check-judge.ts`.

To grade another writer without touching these results, give it its own folder. For Gemini, with `GOOGLE_GENERATIVE_AI_API_KEY` in `.env.local`:

```sh
DIFFCAST_PROVIDER=google DIFFCAST_MODEL=gemini-3.5-flash-lite DIFFCAST_FALLBACK_MODEL=none \
  node eval/run.ts --out docs/eval/gemini-3.5-flash-lite
```

`DIFFCAST_FALLBACK_MODEL=none` matters: a script that a backup model wrote is not counted.

Where the key is somewhere else, write and grade in two steps. The Gemini scripts above were written in GitHub Actions with the key stored as a secret on the demo repo (`--write-only`), then graded here (`--grade-only`), where the judge runs on the local `claude` CLI.
