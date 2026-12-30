# elixir-lang/elixir#16294: Distinguish same-path umbrella files in mix xref graph

**Summary:** Mix xref graph now distinguishes files with the same path across umbrella applications by using paths relative to the invocation directory.

## 1. intro: Distinguish umbrella files in mix xref graph / Prevents false cycles and dropped references

- Mix xref graph merges files with the same relative path across umbrella apps. _[pr]_
- This change uses paths relative to the invocation directory to distinguish them. _[pr]_

## 2. code: Manifests and directories / Passing dependency directories alongside manifests

On screen: h6, rows 24-31

- `manifests` now returns tuples of manifest paths and their relative destination directories. _[h6]_

## 3. code: Absolute source paths / Computing graph source paths using directories

On screen: h5, rows 4-5

- `graph_source_path` turns relative paths into absolute ones when a directory is given. _[h5]_

## 4. risks: Reviewer checklist / Check graph behavior on umbrella apps

- Verify path resolution in `graph_source_path` handles nil directories correctly. _[h5]_
  - (shown) Verify path resolution in `graph_source_path` handles nil directories correctly. _[h5]_
  - (shown) Check manifest tuple handling across `file_references` and task calls. _[h4, h6]_

## 5. test: Testing the change / Running the new umbrella test case

- Run `mix test` to execute the new umbrella test case. _[h9]_
  - (shown) Run `mix test` to execute `distinguishes same-path files across umbrella applications`. _[h9]_

---

# Judge

Accuracy **3**: Most statements hold, but the 'absolute paths' framing in scene 3 is misleading. Path.absname(path, dir) with a cwd-relative dir yields cwd-relative paths, not absolute ones. The 2.said1 tuple claim also skips the nil case.

Clarity **3**: The problem and the fix are clear. The mechanism is thin and misleading: it calls the paths absolute, never shows the resulting paths, and says nothing about the visible effect on options like --source or --sink.

Left out: The PR also updates the docs and existing test expectations (h1, h7, h8), and the manifests change affects the --include-siblings case inside an app as well as the umbrella root. The script never says how the paths come out (apps/bar/lib/x.ex at the root, ../foo/lib/foo.ex inside an app). It also doesn't mention that user-facing options such as --source, --sink and --exclude now take these paths.

- **imprecise** (2.said1) "`manifests` now returns tuples of manifest paths and their relative destination directories."
  h6: manifests returns {manifest, dir} tuples, but the local project's entry has nil dir, and siblings' dir is Path.relative_to_cwd(opts[:dest], force: true), the relative path of the app's dest, not a generic 'destination directory'. Mostly right, nil case omitted.
- **imprecise** (3.title) "Absolute source paths / Computing graph source paths using directories"
  Source paths are made absolute via Path.absname(path, dir), where dir is relative to cwd; the result is not truly absolute (e.g. apps/bar/lib/bar.ex, ../foo/lib/foo.ex in tests). 'Absolute' is misleading.
- **imprecise** (3.said1) "`graph_source_path` turns relative paths into absolute ones when a directory is given."
  h5: Path.absname(path, dir) joins with the relative dir, so the result is relative to the invocation directory, not absolute (tests show apps/bar/lib/bar.ex, ../foo/lib/foo.ex). Also nil dir leaves the path unchanged.
