# fastapi/fastapi#14490: 🐛 Fix OpenAPI for response model with nested computed field

**Summary:** When `separate_input_output_schemas` is false, the OpenAPI schema lookup now also searches nested models and type arguments for computed fields. This fixes response models with a nested computed field referencing the input schema; lists of dataclasses with computed fields are left for later.

## 1. intro: Nested computed fields in OpenAPI / Response models reference the output schema

- `FastAPI` now checks nested models for computed fields when it builds OpenAPI schemas. _[pr, h1, h4]_
- Before, a response model with a nested computed field could reference the `input` schema. _[pr]_

## 2. overview: One source file, two test files / The logic lives in v2.py

- The fix is in `v2.py`, and two test files cover it. _[h1, h2, h4, h12]_

## 3. code: Search nested models / Recursion with a visited set

On screen: h1, rows 4-22, 8-10, 25-34

- `_annotation_has_computed_fields` searches a model and its nested models for computed fields. _[h1]_
- `known_models` stops it from checking the same model twice. _[h1]_
- `_has_computed_fields` still checks the core schema first, for dataclasses. _[h1]_

## 4. code: Check only when needed / Skipped when schemas are separate

On screen: h2, rows 9-11

- The check runs only when `separate_input_output_schemas` is false. _[h2]_
- If it finds nothing, the mode is `validation`. _[h2]_

## 5. code: Regression test for nesting / Request and response use different schemas

On screen: h4, rows 23-28, 42-49

- This test nests `ComputedItem` inside `Envelope`. _[h4]_
- The response must reference `Envelope-Output`, while the request references `Envelope-Input`. _[h4]_

## 6. risks: What to check / Dataclass support is partial

- The main gap: a list of dataclasses with computed fields is still not handled. _[pr, h1]_
  - (shown) A list of dataclasses with computed fields is left to a separate change. _[pr]_
  - (shown) The recursion reads fields only from `BaseModel` types, so dataclasses nested in models are not searched. _[h1]_
  - (shown) Each `_has_computed_fields` call starts with an empty `known_models`, so results are not shared between calls. _[h1]_

## 7. test: How to test it / Compare request and response references

- Run both test files, then compare request and response references in the OpenAPI schema. _[h4, h12]_
  - (shown) Run `tests/test_computed_fields.py` and `tests/test_openapi_separate_input_output_schemas.py`. _[h4, h12]_
  - (shown) Create an app with `separate_input_output_schemas=False` and a POST route that takes and returns `Envelope`. _[h4]_
  - (shown) In `app.openapi()`, check the request uses `Envelope-Input` and the response uses `Envelope-Output`. _[h4]_

---

# Judge

Accuracy **5**: I checked every statement against the hunks and found none that was wrong, unsupported or imprecise. The code logic matches what the script says: the recursion with `known_models`, the check running only when `separate_input_output_schemas` is false, and `validation` as the fallback mode. The dataclass limits match the PR note and the code. `get_args` on a dataclass returns nothing, and a fresh `known_models` is created on each call.

Clarity **4**: A reviewer would learn what changed, how the recursion and visited set work, where to look first (v2.py) and how to test it. One gap remains. The script never explains why the old check missed nested models: it only looked at the top-level core schema. It also leaves out the dataclass handling and the recursion and performance tests.

Left out: The script doesn't mention that the PR also keeps a single dataclass with computed fields working. The new core-schema check in `_has_computed_fields` and the dataclass tests cover it. Scene 3 does say the core schema is checked first, for dataclasses, but it never says why. The reason is that an earlier version of the fix broke that case. The script also skips the recursion test and the test that checks shared models aren't rebuilt for each route.

