# Eval

Does the video tell the truth, and would a reviewer follow it? Target: at least 4 out of 5 for both.

| | Accuracy | Clarity | Statements fully supported |
|---|---|---|---|
| Baseline (18 of 20 graded) | 4.72 | 4.17 | 98.9% of 444 |
| **Final, all 20** | **4.95** | **4.10** | **99.6% of 499** |

- [`results.md`](results.md): the score of every PR, with links to its script and the judge's reasons.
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
- Gemini has not been evaluated.

Rerun with `node eval/run.ts --fresh` (about 15 minutes), then `node eval/check-judge.ts`.

To grade another writer without touching these results, give it its own folder. For Gemini, with `GOOGLE_GENERATIVE_AI_API_KEY` in `.env.local`:

```sh
DIFFCAST_PROVIDER=google DIFFCAST_MODEL=gemini-3.5-flash-lite DIFFCAST_FALLBACK_MODEL=none \
  node eval/run.ts --out docs/eval/gemini-3.5-flash-lite
```

`DIFFCAST_FALLBACK_MODEL=none` matters: a script that a backup model wrote is not counted.
