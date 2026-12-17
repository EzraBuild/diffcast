# dotnet/aspnetcore#70988: Release upgraded connection slot when UpgradeAsync fails

**Summary:** When `UpgradeAsync` fails during its flush, Kestrel now releases the reserved upgraded connection slot, so failed upgrades stop counting against `MaxConcurrentUpgradedConnections`. The normal connection slot is now released only after the flush succeeds, and new tests cover both slots.

## 1. intro: Failed upgrades release their slot / Kestrel HTTP/1.1 connection upgrades

- Kestrel now releases the upgraded connection slot when `UpgradeAsync` fails. _[pr, h1]_
- Before, each failed upgrade kept counting against `MaxConcurrentUpgradedConnections`, which could eventually block valid upgrades. _[pr]_

## 2. code: Cleanup when the flush fails / then the exception continues upward

On screen: h1, rows 11-14, 15-17, 19-24

- `FlushAsync` now sits inside a try block. _[h1]_
- On failure, `IsUpgraded` resets to false, so the same slot isn't released twice. _[h1, pr]_
- Then the stop events fire, `ReleaseOne` returns the slot, and the original exception is rethrown. _[h1, pr]_

## 3. code: Normal slot released later / after the flush, not before

On screen: h1, rows 4-4, 26-26

- `ReleaseConnection` used to run before the flush. _[h1]_
- It now runs after, only when the flush succeeds. _[h1]_

## 4. code: Test: the slot is reusable / even with the failed connection open

On screen: h4, rows 14-28, 36-50

- The new test makes the first upgrade fail with a throwing `OnStarting` callback. _[h4]_
- With `maxUpgraded` set to 1, a second upgrade must succeed while the failed connection stays open. _[h4]_

## 5. risks: What to check / timing and untested paths

- Check the new timing: the normal connection slot is now released only after the flush completes. _[h1]_
  - (shown) `ReleaseConnection` now runs after `FlushAsync`; the PR description does not mention this move. _[h1, pr]_
  - (shown) A client can receive the 101 before the normal slot is free; the existing test now waits. _[h1, h3]_
  - (shown) The new tests do not assert that `RequestUpgradedStop` fires on failure. _[h1, h4, h5]_

## 6. test: How to test it / in-memory functional tests

- Run `ConnectionLimitTests`, which covers both slot types. _[h4, h5]_
  - (shown) Run `FailedUpgradeReleasesUpgradedConnectionSlot`: the second upgrade receives a 101. _[h4]_
  - (shown) Run `FailedUpgradeReleasesConcurrentConnectionSlot`: a second connection is rejected, and the failed one still serves requests. _[h5]_
  - (shown) Run `UpgradedConnectionsCountsAgainstDifferentLimit`: a normal connection works once `UpgradeAsync` returns. _[h2, h3]_

---

# Judge

Accuracy **5**: Every statement matches the h1 code and the tests in h2 to h6. This includes the claims about the moved ReleaseConnection, the untested stop events, and what each test asserts.

Clarity **4**: The script gives the what, the why, how the catch works and where to look. One gap: it never says plainly that on failure the normal slot is kept and the connection stays usable, which is the reason ReleaseConnection moved after the flush.

Left out: On a failed upgrade the normal connection slot is deliberately not released. The connection stays open as a normal connection and still serves requests, and the second new test (FailedUpgradeReleasesConcurrentConnectionSlot) asserts this. The script only touches on it in scene 6.

