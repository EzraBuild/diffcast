# psf/black#5837: Keep bracket hugging consistent with nested magic trailing commas

**Summary:** Under the unstable hug style, Black no longer refuses to hug a sole collection argument just because it fits the line length when it contains a nested magic trailing comma. Previously, adding or removing one character could flip between the hugged and unhugged layouts (#5836).

## 1. intro: Consistent bracket hugging / even with nested magic trailing commas

- Black now hugs brackets consistently when a collection argument contains a nested magic trailing comma. _[pr, h1]_
- Before, 1 character could flip the layout. _[pr, issue]_

## 2. overview: Where the change lives / decision, detection and regression test

- `linegen.py` makes the decision, `lines.py` detects the commas, and a new case file tests them. _[h2, h3, h4]_

## 3. code: A stricter fit check / fitting on one line isn't enough

On screen: h2, rows 6-9, 10-13

- In `_first_right_hand_split`, a body that fits the shorter line length used to block hugging. _[h2]_
- Now it must also pass a second check: `contains_magic_trailing_comma` has to return false. _[h2]_

## 4. code: Finding nested trailing commas / new scan, shared comma logic

On screen: h3, rows 11-22, 24-27

- `contains_magic_trailing_comma` walks the line's leaves, looking for a comma directly before a closing bracket. _[h3]_
- `_has_magic_trailing_comma` now holds the logic shared with the existing check. _[h3, pr]_

## 5. code: The issue becomes a test / hugged input, same hugged output

On screen: h4, rows 31-40, 42-51

- The new test keeps hugging with and without the trailing `X`. _[h4, issue]_

## 6. risks: What to check / scope of the new condition

- Check the scope: 1 nested magic trailing comma anywhere in the body now disables the single-line exception. _[h2, h3]_
  - (shown) A nested magic trailing comma at any depth now bypasses the "do not hug" branch. _[h2, h3]_
  - (shown) The new cases pass list comprehensions; none passes a dictionary as the sole argument. _[h4]_
  - (shown) The new case file does not cover nested one-tuples or single-element subscripts. _[h3, h4]_

## 7. test: Try it yourself / new case, then the issue example

- Run the new test case, then format the issue's example with `--unstable`. _[pr, issue, h4]_
  - (shown) Run `python -m pytest -q 'tests/test_format.py::test_simple_format[preview_hug_parens_nested_magic_comma]'`. _[pr]_
  - (shown) Format the issue's example with `black --unstable`, with and without the trailing `X`. _[issue]_
  - (shown) Confirm both versions keep the hugged `([` and `])` layout. _[h4, issue]_

---

# Judge

Accuracy **4**: No wrong or unsupported statements. Two are imprecise: the 'must also pass' wording in 3.said2, and the scan description in 4.said1, which omits the one-tuple and subscript exclusions and the mode check.

Clarity **4**: The what, why, where and how come across, and the risks and test steps are useful. One gap: the 'must also pass' wording could leave a listener unsure whether a nested comma leads to hugging or not hugging.

Left out: Nothing major. The script could say that the change flips the decision to hug when a nested magic comma is present, and that CI and the full suites pass.

- **imprecise** (3.said2) "Now it must also pass a second check: `contains_magic_trailing_comma` has to return false."
  The new `and not inner_body.contains_magic_trailing_comma()` is a second condition on the do-not-hug branch. The wording 'must also pass' is ambiguous about which outcome it gates. A body with a nested comma now hugs.
- **imprecise** (4.said1) "`contains_magic_trailing_comma` walks the line's leaves, looking for a comma directly before a closing bracket."
  The scan finds a comma followed by a closing bracket, but it also calls _has_magic_trailing_comma(leaf), which excludes one-tuples and single-element subscripts. It returns False when mode.magic_trailing_comma is off.
