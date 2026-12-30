# django/django#22177: Fixed #37436 -- Avoided overwriting when FETCH_PEERS fetches deferred fields.

**Summary:** Avoided overwriting locally modified or deleted peer values when FETCH_PEERS fetches deferred fields.

## 1. intro: Fix FETCH_PEERS Deferred Field Overwriting / Prevents overwriting local modifications and handles deleted rows

- This pull request fixes deferred field handling when peer values are locally modified or deleted. _[pr]_

## 2. overview: Changes Spread Across Three Files / Query utils, release notes, and tests updated

- The changes span `django/db/models/query_utils.py`, release notes, and test files. _[pr]_

## 3. code: Query Utils Update / Checking deleted rows and filtering instances

On screen: h1, rows 4-8

- In `django/db/models/query_utils.py`, a missing field check raises `DoesNotExist` if a row was deleted. _[h1]_

## 4. code: Batch Fetching Logic / Filter instances to fetch only loaded keys

On screen: h2, rows 11-21

- `fetch_many` now filters instances to fetch only those whose attributes are not in `__dict__` and have a primary key set. _[h2]_

## 5. risks: Reviewer Risks & Checks / Verify behavior with modified or deleted peers

- Verify that local modifications on peer instances are preserved during bulk fetching. _[commits]_
  - (shown) Check that local modifications on peers are preserved during bulk fetching. _[commits]_
  - (shown) Verify that missing database rows correctly raise `DoesNotExist` instead of `KeyError`. _[h1, h3]_

## 6. test: New Test Cases Added / Tests cover local modifications and deletions

- New tests in `tests/defer/tests.py` verify preserved local modifications and deleted peer handling. _[h4]_
  - (shown) Run `test_fetch_peers_preserves_local_modification` in `tests/defer/tests.py`. _[h4]_
  - (shown) Run `test_fetch_peers_deleted_peer_does_not_cause_keyerror` in `tests/defer/tests.py`. _[h4]_

---

# Judge

Accuracy **4**: The core claims are correct. Several details are imprecise: the summary's 'deleted peer values', the scene 3 and 4 titles, and the 5.shown2 claim that missing rows raise DoesNotExist, which is true only for the accessed instance.

Clarity **4**: A reviewer learns what changed, why, and where to look (h1 and h2). The two code scenes are muddled by their titles, and the script doesn't explain that a deleted peer is skipped while a deleted accessed instance raises DoesNotExist.

Left out: The fetch_many change also skips instances that already have the field loaded and skips peers without a pk. That skip is covered by the new test_fetch_peers_skips_peer_without_pk.

- **imprecise** (summary) "Avoided overwriting locally modified or deleted peer values when FETCH_PEERS fetches deferred fields."
  The fix stops overwriting locally modified or refreshed values (h2 filters on `attname not in i.__dict__`). Deleted rows are skipped and tolerated, not 'overwriting deleted values'.
- **imprecise** (3.title) "Query Utils Update / Checking deleted rows and filtering instances"
  h1 only adds the deleted-row check. The instance filtering is in h2 (fetch_many), not in this hunk.
- **imprecise** (4.title) "Batch Fetching Logic / Filter instances to fetch only loaded keys"
  The filter keeps instances whose field is NOT yet loaded and whose pk is set. It does not keep 'loaded keys'.
- **imprecise** (5.shown2) "Verify that missing database rows correctly raise `DoesNotExist` instead of `KeyError`."
  DoesNotExist is raised only when the accessed instance's own row is gone (h1). A deleted peer is silently skipped by `if instance.pk in value_by_pk`, and no error is raised for it. The KeyError fix comes from that skip.
