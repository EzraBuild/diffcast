# hashicorp/terraform#39578: funcs: one() no longer marks the entire result as sensitive

**Summary:** `one()` sets `AllowMarked: true` and unmarks only the collection itself, preserving sensitivity on nested attributes.

## 1. intro: One no longer marks entire result sensitive / Fixes #39577 by preserving nested attribute sensitivity

- `one()` no longer marks the entire result as sensitive [refs: pr]. _[pr]_

## 2. overview: Spread across collection logic and tests / Changes function parameter and TestOne suite

- The change updates `internal/lang/funcs/collection.go` and `internal/lang/funcs/collection_test.go` [refs: pr]. _[pr]_

## 3. code: AllowMarked on list parameter / Handles marks on the collection itself

On screen: h2, rows 4-8

- The parameter `list` now sets `AllowMarked: true` to prevent collapsing nested marks [refs: h2]. _[h2]_

## 4. code: New test cases added / Testing nested sensitive attributes in `TestOne`

On screen: h7, rows 4-18

- `TestOne` adds list cases with nested sensitive attributes and collection marks [refs: pr, h7]. _[pr, h7]_

## 5. risks: Reviewer checklist / Check return paths and mark propagation

- Reviewers should check that collection marks are correctly re-applied across every return path [refs: h4, h5, h6]. _[h4, h5, h6]_
  - (shown) Verify `AllowMarked: true` is set on the `list` parameter [refs: h2]. _[h2]_
  - (shown) Check that collection marks are re-applied on every return path [refs: h4, h5, h6]. _[h4, h5, h6]_

## 6. test: How to test / Run TestOne suite

- Run `TestOne` to verify list and tuple nested sensitive attribute test cases pass [refs: pr]. _[pr]_
  - (shown) Run `go test ./internal/lang/funcs/... -run TestOne` [refs: pr]. _[pr]_

---

# Judge

Accuracy **5**: Every statement matches the diff. AllowMarked is set on the list parameter (h2). Args[0].Unmark() is called and marks are re-applied via WithMarks on all return paths (h3–h6). Tests were added to TestOne (h7, h8).

Clarity **4**: The viewer learns what changed, how it works and where to look. The script never explains why the bug happened (cty's UnmarkDeep collapses nested marks to the root). It also leaves out the set limitation, which a reviewer would want to know about.

Left out: The PR's stated limitation: sets still carry nested marks at the root (a cty set limitation). Other functions such as coalesce and matchkeys are out of scope. The script's risks scene leaves this out. It also doesn't mention the tuple test cases (h8) or the changelog entry.

