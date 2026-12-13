# pallets/flask#5928: all teardown callbacks are called despite errors

shape: normal, files: 10, +194 -80, hunks shown: 20, omitted: 0
narration words: 147
attempts: 2, cost: $0.393, time: 42s
first-pass problems: scene 2 (code) sentence 2: the number 3.11 is not in the cited refs | scene 2 (code) sentence 2: the number 3.10 is not in the cited refs | scene 5 (risks) item 1: the number 3.11 is not in the cited refs | scene 5 (risks) item 2: `KeyboardInterrupt` is not in the cited refs. It does not appear in the PR. | scene 6 (test) item 1: the number 3.10 is not in the cited refs | scene 6 (test) item 1: the number 3.11 is not in the cited refs | scene 6 (test) item 2: the number 3.11 is not in the cited refs
final problems: none

**Summary:** Flask now runs every app and request teardown callback and teardown signal, even when some raise. Errors are collected and raised at the end: as nested `ExceptionGroup`s on Python 3.11 and later, or as the first error on 3.10. Tests also now close their response resources.

## 1. intro: Teardown keeps going after errors / Collect errors, raise them at the end

- Flask's docs used to say teardown callbacks must not fail. Now every callback runs, even if some raise. _[pr, h2]_
- Errors are collected and raised at the end. This covers app and request teardown and their signals. _[pr]_

## 2. code: The `_CollectErrors` helper / A context manager that silences errors

hunk h9, focus 17-26, 28-34

- `__exit__` records any exception in `errors` and returns `True`, so the exception is suppressed. _[h9]_
- `raise_any` raises a `BaseExceptionGroup` on Python 3.11 and later. On 3.10 it raises only the first error. _[h9, pr]_

## 3. code: Each teardown call is wrapped / In `do_teardown_request` and `do_teardown_appcontext`

hunk h4, focus 10-23

- Each teardown function and the `request_tearing_down` signal run inside `with collect_errors`. _[h4]_
- `do_teardown_appcontext` uses the same pattern, with the message "Errors during app teardown". _[h5]_

## 4. code: Context pop replaces try/finally / Groups the two inner groups together

hunk h7, focus 6-17, 21-27

- `pop` now wraps request teardown, `close`, app teardown and `appcontext_popped` separately. _[h7]_
- `_cv_app.reset` always runs. The collected errors are then raised as "Errors during context teardown". _[h7]_

## 5. risks: What to double-check / 

- On Python 3.11 and later, teardown errors now arrive as exception groups. On 3.10, only the first error is raised. _[h9, pr]_
  - item: On 3.11 and later, callers that caught a plain exception from teardown now get a `BaseExceptionGroup`. _[h9, h11, pr]_
  - item: `__exit__` suppresses any `BaseException` until `raise_any` runs at the end. _[h9]_
  - item: On 3.10, only the first error is raised. The other errors are dropped. _[h9, pr]_

## 6. test: How to verify / 

- The new `test_robust_teardown` raises from 4 callbacks and checks that all 4 run. _[h11]_
  - item: Run `test_robust_teardown` on Python 3.10 and on 3.11 or later. _[h11, pr]_
  - item: Check that all 4 failing callbacks run. On 3.11 and later, expect 2 nested groups of 2 errors each. _[h11, pr]_
  - item: Run the rest of the tests, which now close their responses with `with` blocks. _[h12, h17, pr]_
