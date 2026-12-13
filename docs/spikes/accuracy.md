# Spike: script accuracy on 5 PRs (#3)

Date: 2026-12-13. Verdict: **go.** Average accuracy 4.8 / 5 and clarity 4.2 / 5. No invented claim survived the checks.

## Setup

- Context: PR title and body, linked issue, commit messages, CI status, file list, and the diff hunks ranked by importance within a ~48K-character budget (`src/context/`). Each hunk has an id (`h3`) and numbered rows.
- Script: a Zod-checked scene list (`src/script/schema.ts`). Every sentence lists its refs: hunk ids, or `pr`, `issue`, `commits`, `ci`.
- Checks (`src/script/validate.ts`): refs exist; code scenes show a hunk the model saw and zoom inside its rows; each `backticked` identifier and each number appears in the cited refs; 60 to 150 words; 3 to 7 scenes. On failure the model gets one repair turn with the list of problems.
- Model: `claude-opus-5-5`, run through the local `claude` CLI because this machine has no API key yet. The Action will call the API directly (issue #6).
- Grading: I read each script against its diff and graded accuracy (every claim true and supported) and clarity (would a reviewer understand the change in 60 seconds) from 1 to 5. Scripts are in `docs/spikes/accuracy/`.

## Results

| PR                                                      | Shape  | Repairs | Words | Accuracy | Clarity | Notes                                                                                         |
| ------------------------------------------------------- | ------ | ------- | ----- | -------- | ------- | --------------------------------------------------------------------------------------------- |
| vitejs/vite#24337 (TS, perf fix, +61 -27)               | normal | 0       | 133   | 5        | 4       | One weak risk item, but true. Narration reads code expressions aloud.                         |
| pallets/flask#6096 (Python, bug fix, +23 -5)            | normal | 1       | 143   | 5        | 4       | Real risks found (bad port now fails in `urlsplit`; cookie domain falls back to `localhost`). |
| BurntSushi/ripgrep#3627 (Rust, feature, +86 -1)         | normal | 1       | 131   | 4        | 5       | "Each branch logs a trace message" is slightly wrong: the single-thread branch doesn't.       |
| pallets/flask#5928 (Python, behaviour change, +194 -80) | normal | 1       | 147   | 5        | 4       | First pass invented `KeyboardInterrupt`; the check caught it and the repair removed it.       |
| charmbracelet/bubbletea#1915 (Go, +3,253 -45, 35 files) | huge   | 1       | 135   | 5        | 4       | 25 of 56 hunks shown. Ten claims spot-checked, all true.                                      |
| **Average**                                             |        |         | 138   | **4.8**  | **4.2** |                                                                                               |

Time per script: 17 to 48 seconds. Cost through the CLI: $0.15 to $0.61 (it adds ~10K tokens of its own per call). Through the API with prompt caching on the repair turn it should be lower; issue #6 measures it.

## What the checks caught on the first pass

- An identifier that is nowhere in the PR (`KeyboardInterrupt`).
- Numbers cited from the wrong ref (`3.11` cited to a hunk instead of the PR text; `163` from the issue cited elsewhere).
- A command not in the PR (`go test`).

Four of five first drafts had at least one problem. All five passed after one repair. Without the checks, those would have been spoken as fact.

## Changes to make in the real build

1. **Speakable narration** (#6, #8): the model quotes expressions like `config.command !== 'build'`. Tell it to name code, not read operators; make the TTS text from the caption text (split camelCase, drop backticks).
2. **Linked issues as URLs** (#5): `Fixes https://github.com/pallets/flask/issues/6093` was not recognised.
3. **Risk scene filler** (#6): "Most risks sit in the renderer" says nothing. The spoken line should state the top risk.
4. **Prompt caching** (#6): put the PR context first so the repair turn reuses the cache.
5. **Independent grading** (#12): I graded my own pipeline here. The 20-PR eval adds an LLM judge with a fixed rubric, plus my spot checks, to reduce that bias.
