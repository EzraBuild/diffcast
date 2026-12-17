# hashicorp/terraform#39578: funcs: one() no longer marks the entire result as sensitive

**Summary:** `one()` now keeps sensitive marks on the nested attribute they belong to, instead of marking the whole returned value as sensitive. It sets `AllowMarked` on its `list` parameter and re-applies only the collection's own marks to the result, consistent with `list[0]`.

## 1. intro: one() keeps nested marks in place / Only the sensitive attribute stays sensitive

- `one` no longer marks its whole result as sensitive when only a nested attribute is sensitive. _[pr, issue]_
- Before, every mark in the argument ended up on the whole result. _[pr, commits]_

## 2. code: The parameter now allows marks / The function handles them itself

On screen: h2, rows 8-8, 4-7

- The `list` parameter now sets `AllowMarked`, so the function handles marks itself. _[h2]_
- Marks on the element, or nested inside it, stay where they are. _[h2]_

## 3. code: Unmark only the collection / Its marks are kept for later

On screen: h3, rows 4-5

- `Unmark` now takes marks off the collection only, and keeps them in `marks`. _[h3, pr]_

## 4. code: Collection marks go back on / Lists, sets and tuples

On screen: h6, rows 1-5, 10-16

- For a list or set, the single element gets those collection marks back through `WithMarks`. _[h6]_
- The tuple branch does the same, including its null result. _[h6]_

## 5. code: Tests pin the nested mark / List case in TestOne

On screen: h7, rows 4-18

- This test puts a mark on `secret` and expects `public` to stay unmarked. _[h7]_

## 6. risks: What to check / Sensitivity is now more precise

- Check the exposure change: attributes beside a sensitive one can now reach non-sensitive outputs. _[pr, issue, h7]_
  - (shown) Attributes beside a sensitive one are no longer marked sensitive in `one()` results. _[pr, h7]_
  - (shown) Sets still carry nested marks at the root, a `cty` limitation. _[pr]_
  - (shown) The added cases cover lists and tuples, not the unknown-length path that now uses `WithMarks`. _[h4, h7, h8]_

## 7. test: How to test it / Use the issue's configuration

- To test it, plan the issue's configuration and confirm `via_one` is accepted. _[issue]_
  - (shown) Save the issue's configuration as `main.tf` and run `terraform plan`. _[issue]_
  - (shown) Confirm `via_one` and `via_index` are both accepted. _[issue]_
  - (shown) Run `TestOne`, including the new list and tuple cases. _[pr, h7, h8]_

---

# Judge

Accuracy **5**: Every statement matches the hunks: AllowMarked is set, Unmark and WithMarks are used on every return path, the new tests cover lists and tuples, and the set limitation is stated. The coverage gap about the unknown-length path is also fair, because no hunk adds a test for it.

Clarity **5**: A listener hears what changed, why (cty deep-unmarks and re-marks the root), how the fix works (Unmark, then WithMarks on each return path), where to look (collection.go, then the tests), and how to test it. It also names the risks.

Left out: Nothing major. The script doesn't say that the null and unknown return paths also keep the collection's marks (h4 and h5), though it does mention the unknown path in the risks scene.

