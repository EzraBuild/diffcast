# tokio-rs/tokio#8840: docs: format code in doc string

**Summary:** This pull request formats code inside doc strings across multiple files using unstable formatting features.

## 1. intro: Format code in doc string / Unstable formatting updates across documentation

- This pull request formats code in doc strings across multiple files. _[pr]_
- It applies unstable formatting features to adjust imports, indentation, and spacing. _[pr]_

## 2. code: Fixing import order / stream_ext.rs

On screen: h2, rows 4-5

- In `stream_ext.rs`, imports are reordered. _[h2]_
- `Stream` now precedes `StreamExt`. _[h2]_

## 3. code: Spacing adjustments / barrier.rs

On screen: h11, rows 4-5

- In `barrier.rs`, a missing space is added to the closure. _[h11]_

## 4. risks: Reviewer checklist / Check documentation examples compile

- Verify that all modified documentation examples remain valid. _[pr]_
  - (shown) Verify doc tests still compile successfully. _[ci]_

## 5. test: Testing changes / Run documentation tests

- Run tests to confirm all 83 checks pass. _[ci]_
  - (shown) Run cargo test to ensure doc tests pass. _[ci]_

---

# Judge

Accuracy **4**: Nothing wrong, but several imprecise statements: the blank-line removals are omitted, the 'closure' spacing is slightly misdescribed, and the 83 checks are CI results.

Clarity **3**: Gist comes across, but only two trivial hunks are shown, the dominant change (blank-line removal) and indentation fix are never explained, and the risks and test scenes are generic.

Left out: Most of the PR is deleting stray trailing blank doc-comment lines (`//!`/`///`) in 6 files, and the script never mentions this; it also skips the indentation fix in the merge example (h3), the largest hunk.

- **imprecise** (1.said2) "It applies unstable formatting features to adjust imports, indentation, and spacing."
  Changes are import sort, indentation, spacing, but the most common change (6 of 9 files) is removing blank trailing `//!`/`///` lines, which is omitted; also it was picked changes from unstable fmt, not all.
- **imprecise** (3.said1) "In `barrier.rs`, a missing space is added to the closure."
  h11 changes `move||` to `move ||`: a missing space before the closure's pipes, not the closure itself; same fix also in h12 (two places).
- **imprecise** (5.said1) "Run tests to confirm all 83 checks pass."
  CI shows 83 passed, 0 failed; that's already CI status, not something a local test run would reproduce as '83 checks'.
- **imprecise** (5.shown1) "Run cargo test to ensure doc tests pass."
  `cargo test` runs doc tests but in a multi-crate workspace you need `cargo test --doc` per affected crate (tokio-stream, tokio-util, tokio-test, tokio); plain cargo test at root with feature flags may skip tokio's doc tests.
