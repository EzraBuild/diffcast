# elixir-lang/elixir#16294: Distinguish same-path umbrella files in mix xref graph

**Summary:** `mix xref graph` now names umbrella files by their path relative to the current directory, in both graph output and file options. Previously, files with the same relative path in different apps were merged, which could create false cycles or hide real ones.

## 1. intro: Same-path umbrella files stay separate / Clearer nodes in mix xref graph

- `mix xref graph` now tells apart umbrella files that share the same relative path. _[pr]_
- Before, merging them could create false cycles or hide real ones. _[pr, issue]_

## 2. code: Manifests carry their app directory / The current project gets nil

On screen: h6, rows 24-28, 30-30

- `manifests` now pairs each sibling manifest with its app directory, relative to the current directory. _[h6]_
- The current project's own manifest gets `nil`. _[h6]_

## 3. code: Graph nodes use the new path / Applied while collecting module sources

On screen: h4, rows 4-11

- `file_references` runs each source path through `graph_source_path`. _[h4]_

## 4. code: A small path helper / Two clauses, with or without a directory

On screen: h5, rows 4-5

- That helper prepends the app directory, or leaves the path alone for `nil`. _[h5]_

## 5. code: Regression test with colliding paths / Run from a child and the root

On screen: h9, rows 7-13, 33-38

- In the new test, `foo` and `bar` both have a `lib/foo.ex`. _[h9]_
- From `bar`, the sibling file shows as `../foo/lib/foo.ex`. _[h9]_

## 6. risks: File options change at the root / Short paths no longer match there

- At the umbrella root, file options now need the app's path too. _[pr, h9]_
- There, `lib/x.ex` as a sink raises an error. _[h9]_
  - (shown) At the umbrella root, `--sink lib/x.ex` raises "Sinks could not be found". _[h9]_
  - (shown) Graph output changes even without collisions: `lib/bar.ex` becomes `apps/bar/lib/bar.ex` at the root. _[h7]_
  - (shown) `calls` and the `file_callers` lookup ignore the new directory, so their paths stay app-relative. _[h2, h3]_

## 7. test: Try it in an umbrella / Use the example from the issue

- Run the graph from the umbrella root, then inside a child with `--include-siblings`. _[issue, h1]_
- Same-path files should appear separately. _[pr]_
  - (shown) Create apps `a` and `b` from the issue, each with a `lib/util.ex`. _[issue]_
  - (shown) At the root, run `mix xref graph --format cycles --fail-above 0` and expect no cycles. _[issue, pr]_
  - (shown) Inside `apps/b`, run `mix xref graph --include-siblings` and look for `../a/lib/util.ex`. _[issue, h6, h9]_

---

# Judge

Accuracy **5**: I checked every statement against the hunks. The `manifests` tuples, `graph_source_path`, the unchanged `calls` and `file_callers`, the test paths and the sink error all match the diff.

Clarity **5**: The script follows a clear order: the problem, then `manifests`, then `file_references`, then the helper, the test and the breaking change at the root. It ends with concrete steps to try. A reviewer would know what changed, why, how it works and where to look first.

Left out: The script skips the docs rewrite in h1 (the old "without any namespacing" text is replaced) and the CHANGELOG entry. Both are minor.

