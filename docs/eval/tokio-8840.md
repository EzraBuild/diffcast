# tokio-rs/tokio#8840: docs: format code in doc string

**Summary:** Formats code examples in Tokio's doc comments, continuing #8833: one import is sorted, one block is re-indented, spaces are added, and extra empty comment lines are removed. Every changed line is a comment.

## 1. intro: Formatting code in doc comments / A continuation of #8833

- Code examples inside Tokio's doc comments get a formatting pass. _[pr]_
- It continues #8833, using unstable formatter features and picking only some of the changes. _[pr]_

## 2. overview: Where the edits land / Mostly the stream extension docs

- Most edits are in `stream_ext.rs`. _[pr, h2, h3, h4, h5]_
- `join_map.rs` and `barrier.rs` get spacing fixes. _[h9, h11, h12]_
- The other files only lose an empty comment line. _[h1, h6, h7, h8, h10, h13]_

## 3. code: Assertions get correct indentation / The block lacked one space

On screen: h3, rows 4-18, 1-13

- In the `merge` example, the assertions move right by one space. _[h3, pr]_
- They now line up with the closing line of the spawned task above. _[h3]_

## 4. code: One import is sorted / Missed in the earlier PR

On screen: h2, rows 2-5

- The same example also has its `tokio_stream` import reordered. _[h2, pr]_
- `Stream` now comes before `StreamExt`. _[h2]_

## 5. risks: What to double-check / Only comment lines change

- No real risk shows up: every changed row is a comment line. _[h1, h2, h3, h4, h5, h6, h7, h8, h9, h10, h11, h12, h13]_
- The most useful check is that the edited examples still compile as doc tests. _[h2, h3, h4, h5, h9]_
  - (shown) Edited examples in `stream_ext.rs` and `join_map.rs` should still compile as doc tests. _[h2, h3, h4, h5, h9]_
  - (shown) Removed lines should be empty comment lines, with no documentation text lost. _[h1, h6, h7, h8, h10, h13]_

## 6. test: How to test it / Doc tests and a quick read

- Run the doc tests for the touched crates, then read the rendered `merge` example. _[h3, h6, h9, h10]_
- CI shows 83 checks passed and 0 failed. _[ci]_
  - (shown) Run the doc tests for `tokio-stream`, `tokio-util`, `tokio-test` and `tokio`. _[h3, h6, h9, h10]_
  - (shown) Build the docs and read the `merge` example's indentation. _[h3]_
  - (shown) Confirm the diff touches only comment lines. _[h1, h2, h3, h4, h5, h6, h7, h8, h9, h10, h11, h12, h13]_

---

# Judge

Accuracy **5**: Every statement matches the hunks. All changes are comment-only, and stream_ext.rs holds 10 of the 13 added lines. The other files each lose exactly one empty comment line, except join_map.rs and barrier.rs, which get spacing fixes. The merge example's assertions go from 3 to 4 spaces, and the import becomes `{Stream, StreamExt}`.

Clarity **4**: A reviewer would learn what changed, why (a continuation of #8833), and where to look first (the merge example). The one gap is that the other spacing fixes are only mentioned in general terms, with no concrete examples.

Left out: Nothing important. The script skips the other spacing fixes in stream_ext.rs (`vec![1, 2, 3]`, the `skip_while` vec) and the closure `move ||` fix in barrier.rs. It also doesn't say that the 83 CI checks aren't necessarily doc tests.

