# django/django#22177: Fixed #37436 -- Avoided overwriting when FETCH_PEERS fetches deferred fields.

**Summary:** Accessing a deferred field with `FETCH_PEERS` no longer overwrites values that peers have already modified or loaded, and it tolerates peers whose rows were deleted. If the accessed instance's own row is gone, `DoesNotExist` is raised.

## 1. intro: FETCH_PEERS stops overwriting peers / Deleted rows are tolerated too

- Fetching a deferred field through `FETCH_PEERS` no longer overwrites values that peers already hold. _[h2, h3, commits]_
- It also tolerates peers whose database rows were deleted. _[h2, commits]_

## 2. overview: One fix, tests, release note / The logic sits in query_utils.py

- The fix is in `query_utils.py`, with tests and a release note alongside. _[h1, h2, h3, h4, h5]_

## 3. code: fetch_many filters peers first / Only missing values are fetched

On screen: h2, rows 11-13, 19-21

- `fetch_many` now builds a `to_fetch` list first. _[h2]_
- It keeps only instances that lack the field and have a primary key set. _[h2]_
- After the query, instances missing from `value_by_pk` are skipped, where the old lookup raised `KeyError`. _[h2, h3]_

## 4. code: Missing row raises DoesNotExist / Checked right after the fetch

On screen: h1, rows 3-8

- Back in `__get__`, the field may still be missing after the fetch. _[h1]_
- In that case, it now raises `DoesNotExist`. _[h1]_

## 5. code: Local changes survive / The other peer gets its database value

On screen: h4, rows 4-14

- One test changes `value` on `p1`, reads it from `p2`, and checks the local change survives. _[h4]_

## 6. risks: What to check / One described case lacks a test

- The added tests cover local edits, but none covers a peer loaded through `refresh_from_db`. _[h3, h4, h5, commits]_
  - (shown) No added test loads a peer with `refresh_from_db(fields=...)` before the peer fetch. _[h3, h4, h5, commits]_
  - (shown) The `DoesNotExist` check runs after any fetch mode; its comment mentions only `FETCH_PEERS`. _[h1]_
  - (shown) CI shows a failure: Run Quality Checks on a PR. _[ci]_

## 7. test: How to test it / Run the suite, then try refresh

- Run `tests/defer/tests.py`, then try `refresh_from_db` by hand. _[h3, h4, h5, commits]_
  - (shown) Run the tests in `tests/defer/tests.py`. _[h4, h5]_
  - (shown) Refresh `value` on one peer, change its row, then read `value` on another peer. _[h2, h3, h4, commits]_
  - (shown) Delete a peer's row, then read its deferred field and expect `DoesNotExist`. _[h1, h4]_

---

# Judge

Accuracy **5**: Every statement checks out against the hunks: the to_fetch filter, the `in value_by_pk` guard, the post-fetch DoesNotExist check, the tests, the CI failure and the missing refresh_from_db test.

Clarity **4**: A reviewer would learn what changed, how fetch_many and __get__ now work, and where to look first. The gap is that the script never says the no-pk filter is part of the change, nor why the change was needed (an already-loaded peer value was overwritten, and deleted rows raised KeyError).

Left out: The no-pk peer skip: fetch_many now ignores peers without a primary key, and the PR adds test_fetch_peers_skips_peer_without_pk. The script never mentions it.

