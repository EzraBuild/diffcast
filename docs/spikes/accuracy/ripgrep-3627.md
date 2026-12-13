# BurntSushi/ripgrep#3627: feat: support RIPGREP_THREADS environment variable (#3317)

shape: normal, files: 4, +86 -1, hunks shown: 7, omitted: 0
narration words: 131
attempts: 2, cost: $0.276, time: 35s
first-pass problems: script: narration is 152 words; the limit is 150 (60 seconds) | scene 2 (overview) sentence 1: the number 3 is not in the cited refs | scene 5 (risks) item 2: the number 8 is not in the cited refs | scene 5 (risks) item 4: `--generate` is not in the cited refs. It does not appear in the PR. | scene 6 (test) item 1: the number 3 is not in the cited refs | scene 6 (test) item 2: `RIPGREP_THREADS=2` is not in the cited refs. It does not appear in the PR. | scene 6 (test) item 2: `--trace` is not in the cited refs. It does not appear in the PR. | scene 6 (test) item 3: `RIPGREP_THREADS=nope` is not in the cited refs. It does not appear in the PR. | scene 6 (test) item 4: `--threads 1` is not in the cited refs. It does not appear in the PR.
final problems: none

**Summary:** Adds a `RIPGREP_THREADS` environment variable that sets the default thread count when `--threads` is not passed. CLI flags take precedence. The man page also gets a new "ENVIRONMENT VARIABLES" section.

## 1. intro: RIPGREP_THREADS sets default threads / Closes the linked issue

- ripgrep now reads a default thread count from the `RIPGREP_THREADS` environment variable. _[pr, h5]_
- The issue wants multi-user systems to limit CPU use without remembering `-j`. _[issue]_

## 2. overview: Four files touched / Logic, docs, and tests

- `hiargs.rs` holds the logic. `defs.rs` and `template.rg.1` document it. `tests/feature.rs` adds tests. _[h5, h1, h3, h7]_

## 3. code: Thread count precedence / CLI, then env, then heuristic

hunk h5, focus 4-5, 6-16, 17-23

- The environment is read only when `low.threads` is unset. _[h5]_
- Sorting or a single file still forces 1 thread. Otherwise the CLI value wins, then the env value. _[h5]_
- Last comes `default_thread_count`, and each branch logs a trace message. _[h5]_

## 4. code: Parsing the variable / Invalid values are errors

hunk h6, focus 13-21, 5-7

- `threads_from_env` parses the variable as a `usize` and errors if parsing fails. _[h6]_
- A value of `0` maps to `None`, so the heuristic applies. _[h6]_

## 5. risks: What to double-check / 

- A bad value now stops every search with an error. _[h6, h7]_
- The tests check exit codes only, not the thread count used. _[h7]_
  - item: An invalid `RIPGREP_THREADS` value now makes searches fail with exit code 2. _[h6, h7]_
  - item: Values are converted with `to_string_lossy` before parsing. _[h6]_
  - item: The tests check only exit codes, not how many threads actually run. _[h7]_

## 6. test: How to test / 

- Run the new `f3317` tests. _[h7]_
- Check that `--threads` still overrides a bad env value. _[h7]_
  - item: Run the new `f3317` tests in `tests/feature.rs`. _[h7]_
  - item: Set `RIPGREP_THREADS` to a valid value and check the trace log for the env message. _[h5]_
  - item: Set `RIPGREP_THREADS` to `nope` and confirm exit code 2. _[h7]_
  - item: Pass `--threads` with a bad env value and confirm exit code 0. _[h7]_
