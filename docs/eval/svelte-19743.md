# sveltejs/svelte#19743: feat: deprecate actions (`use:`) in favour of attachments (`{@attach …}`)

**Summary:** Deprecates actions (`use:`) in favour of attachments (`{@attach ...}`) by adding an `action_deprecated` compiler warning, `@deprecated` type tags and updated docs. It restores an earlier change that had been reverted; the description says the original should have been merged later (not this year).

## 1. intro: Svelte deprecates actions / Attachments are the replacement

- Svelte actions, the `use:` directive, become deprecated in favour of attachments. _[pr, h1]_
- The commit restores an earlier deprecation that had been reverted. _[commits]_

## 2. overview: Compiler, types and docs / One deprecation, announced in three places

- The compiler gets a new warning, the public types get deprecation tags, and the docs now point to attachments. _[h8, h10, h6, h7, h2, h3]_

## 3. code: The compiler now warns / Raised during the analyze phase

On screen: h8, rows 10-13

- In the analyze phase, `UseDirective` now calls `action_deprecated` before anything else. _[h8]_

## 4. code: A new warning function / The message names the replacement

On screen: h10, rows 4-10

- The new `action_deprecated` function issues the warning. _[h10]_
- Its message tells authors to use attachments instead. _[h10]_

## 5. code: How to migrate an action / Convert it with fromAction

On screen: h5, rows 5-10, 12-13

- The warning docs show the migration path. _[h5]_
- Wrap an existing action with `fromAction`, imported from `svelte/attachments`. _[h5]_
- When the action takes a value, pass it as a function in the second argument. _[h5]_

## 6. risks: Check the merge timing / Then the new warnings

- The main thing to check is timing: the description says the original should have merged later, not this year. _[pr]_
  - (shown) Description says the original should have been merged later, not this year. _[pr]_
  - (shown) Components using `use:` now produce an `action_deprecated` compile warning. _[h8, h10]_
  - (shown) `Action` and `ActionReturn` are also tagged deprecated in the `svelte/attachments` type declarations. _[h18, h19]_

## 7. test: Try both syntaxes / Only the action should warn

- To test it, compile the `action-deprecated` sample, and expect a warning on the `use:` line only. _[h12, h13]_
  - (shown) Compile the `action-deprecated` sample; expect 1 warning, on line 5. _[h12, h13]_
  - (shown) Compile the `runes-legacy-syntax-warnings` sample; expect `action_deprecated` on line 13. _[h14, h15]_
  - (shown) Run the custom elements `action` browser test and check its expected warning. _[h11]_

---

# Judge

Accuracy **5**: Every statement matches the diff: the `action_deprecated` warning, the `UseDirective` call, the `fromAction` migration docs, the type tags and the test line numbers.

Clarity **4**: A reviewer would know what changed, how the warning is raised, where to look first and how to test it. One gap: the script never says the warning fires for every `use:` directive in any component, or that this is a minor-version change. Scene 6 also spends its time on merge timing and less on review risks.

Left out: The script never says the change is a minor-version feature, and it never says that every `use:` directive warns, including on `svelte:body`. Both are visible in the changeset and the UseDirective hunk. Authors will see the warning in existing code, which is worth knowing.

