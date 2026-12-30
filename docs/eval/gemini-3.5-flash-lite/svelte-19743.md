# sveltejs/svelte#19743: feat: deprecate actions (`use:`) in favour of attachments (`{@attach …}`)

**Summary:** This PR deprecates actions (`use:`) in favour of attachments (`{@attach ...}`) and adds compiler warnings for them.

## 1. intro: Deprecate actions in favour of attachments / Reverting an early merge of action deprecation

- This PR deprecates actions in favour of attachments, reverting an early merge. _[pr, commits]_
- All 15 CI checks passed successfully. _[ci]_

## 2. overview: Spread across documentation, compiler, and types / Files changed across core packages and docs

- Changes span documentation, compiler warnings, public action types, and test suites. _[pr]_

## 3. code: Emit compiler warning for deprecated actions / Visitor and warning definition updates

On screen: h8, rows 10-13

- `UseDirective` now invokes `w.action_deprecated` when visiting action nodes. _[h8]_

## 4. code: Add warning message and documentation / New `action_deprecated` warning definition

On screen: h10, rows 8-10

- `action_deprecated` is added to warnings with a link to documentation. _[h10]_

## 5. code: Mark action types as deprecated / TypeScript definitions updated with deprecation tags

On screen: h6, rows 4-6

- `ActionReturn` and `Action` in `public.d.ts` are marked deprecated, pointing users to attachments. _[h6, h7]_

## 6. risks: Reviewer checklist / Validate warnings and type definitions

- Verify that all new validator tests expect the correct `action_deprecated` warning message. _[h13, h15]_
  - (shown) Verify warning output matches validator test expectations. _[h13, h15]_
  - (shown) Check `@deprecated` annotations in TypeScript definitions. _[h6, h7, h16, h17]_

## 7. test: Testing instructions / Run validation and runtime tests

- Run the validator and browser test suites to check that action usage correctly triggers the new warning. _[h11, h13, h15]_
  - (shown) Run validator tests to confirm warnings trigger on `use:` usage. _[h13, h15]_
  - (shown) Run custom-elements browser tests. _[h11]_

---

# Judge

Accuracy **4**: Core claims are right. Two statements are imprecise: the revert framing (1.said1) and the docs-link claim (4.said1).

Clarity **4**: The change, its location and the tests come across clearly. The revert-of-revert history is muddled, and the script never mentions the `fromAction` migration path.

Left out: The script omits that the deprecation docs recommend `fromAction` from `svelte/attachments` for migration, and that the warning fires for every `use:` directive, including in runes mode.

- **imprecise** (1.title) "Deprecate actions in favour of attachments / Reverting an early merge of action deprecation"
  Title is a revert-of-revert re-landing the deprecation; 'Reverting an early merge' is roughly the PR description (original merged too early), but the PR itself is Revert of Revert, re-applying the feature.
- **imprecise** (1.said1) "This PR deprecates actions in favour of attachments, reverting an early merge."
  The PR re-applies the deprecation by reverting a revert; it doesn't revert an early merge itself. The description says the original should have been merged later, so it's loosely right but the direction is muddled.
- **imprecise** (4.said1) "`action_deprecated` is added to warnings with a link to documentation."
  The warning is added to codes and a function in warnings.js; the message text links to https://svelte.dev/e/action_deprecated, and the docs are in template.md/compile-warnings.md, not in warnings.js itself with a docs link to attachments.
