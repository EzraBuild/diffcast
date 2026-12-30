# fastapi/fastapi#14490: 🐛 Fix OpenAPI for response model with nested computed field

**Summary:** This pull request fixes incorrect OpenAPI schemas for nested models and dataclasses with computed fields by recursively checking computed fields.

## 1. intro: Fix OpenAPI for Nested Computed Fields / Updates schema generation for nested computed fields

- This pull request fixes OpenAPI generation for models with nested computed fields. _[pr]_

## 2. code: Add Recursive Check / Checks annotations recursively for computed fields

On screen: h1, rows 4-22

- `_annotation_has_computed_fields` recursively inspects model annotations to detect any nested computed fields. _[h1]_

## 3. code: Update Computed Fields Check / Uses annotation helper for validation

On screen: h1, rows 25-34

- `_has_computed_fields` now delegates to `_annotation_has_computed_fields` to check field annotations. _[h1]_

## 4. risks: Reviewer Checklist / Checklist of potential edge cases

- Verify that recursive model traversal handles cyclic definitions correctly. _[h1]_
  - (shown) Check recursive handling of `BaseModel` subclasses in `_annotation_has_computed_fields`. _[h1]_
  - (shown) Verify dataclass core schema checks for computed fields. _[h1]_

## 5. test: Testing Changes / New regression tests added

- Run the test suite to verify input and output OpenAPI schemas. _[commits]_
  - (shown) Run pytest on `tests/test_computed_fields.py`. _[commits]_
  - (shown) Run pytest on `tests/test_openapi_separate_input_output_schemas.py`. _[commits]_

---

# Judge

Accuracy **4**: Nothing is wrong or unsupported. Several statements are imprecise: the summary overstates the recursion as covering dataclasses, and 3.said1 omits that the direct core-schema check runs first.

Clarity **3**: The main change comes across, but the script doesn't explain the actual bug (the Input ref in the response schema), the separate_input_output_schemas=False condition, or how the check feeds override_mode. The reviewer would need the diff to understand how it works.

Left out: The script never says the bug only occurs with separate_input_output_schemas=False. In that mode the response model wrongly reused the Input schema. It also leaves out that a list of dataclasses is explicitly left unfixed. The PR also caches results to avoid rebuilding schemas per route (h7), and the script doesn't mention that.

- **imprecise** (summary) "This pull request fixes incorrect OpenAPI schemas for nested models and dataclasses with computed fields by recursively checking computed fields."
  The fix recursively checks nested BaseModel annotations. Dataclasses are handled only by checking the top-level core schema's computed_fields (h1), not by recursion. The PR says nested dataclasses in a list are not handled.
- **imprecise** (1.said1) "This pull request fixes OpenAPI generation for models with nested computed fields."
  The PR fixes OpenAPI generation for models that contain nested models with computed fields. That only matters when separate_input_output_schemas=False. 'Models with nested computed fields' is roughly right but leaves out that condition.
- **imprecise** (2.said1) "`_annotation_has_computed_fields` recursively inspects model annotations to detect any nested computed fields."
  The helper does recurse, but it inspects BaseModel subclasses and the generic args of annotations (list, Optional, etc.). It tracks known_models to stop cycles. It does not recurse into dataclasses.
- **imprecise** (3.said1) "`_has_computed_fields` now delegates to `_annotation_has_computed_fields` to check field annotations."
  _has_computed_fields delegates to the helper only as a fallback. It first checks the dataclass or top-level core schema's computed_fields and returns True if any exist. The delegation is also not used for 'validation' as such. It decides whether to override the schema mode.
