# dotnet/aspnetcore#70988: Release upgraded connection slot when UpgradeAsync fails

**Summary:** Kestrel now releases the upgraded connection slot when UpgradeAsync fails before the response starts, preventing permanent slot leaks.

## 1. intro: Fix Kestrel upgraded connection slot leak / Releases slot when UpgradeAsync fails

- When `UpgradeAsync` fails before the response starts, Kestrel now releases the reserved upgraded connection slot [refs: pr]. _[pr]_

## 2. code: Handling upgrade failure / Releasing connection slot on exception

On screen: h1, rows 11-24

- On failure, `IsUpgraded` resets to `false` and the slot is released [refs: h1]. _[h1]_

## 3. code: Adding test coverage / Verifying slot release on failure

On screen: h4, rows 4-53

- A new test named `FailedUpgradeReleasesUpgradedConnectionSlot` verifies that a failed upgrade releases the slot [refs: pr, h4]. _[pr, h4]_

## 4. risks: Reviewer checklist / Verify exception handling and slot management

- Double check that `IsUpgraded` is reset and the connection count is released when an exception occurs [refs: h1]. _[h1]_
  - (shown) Check that `IsUpgraded` is reset properly in the `catch` block [refs: h1]. _[h1]_
  - (shown) Ensure `UpgradedConnectionCount.ReleaseOne()` executes after `FlushAsync()` fails [refs: h1]. _[h1]_

## 5. test: Testing instructions / Run functional tests

- Run `ConnectionLimitTests` to verify that failed upgrades successfully release their slots [refs: pr]. _[pr]_
  - (shown) Run `ConnectionLimitTests` to verify connection slot handling [refs: pr]. _[pr]_

---

# Judge

Accuracy **5**: Every statement matches the h1 catch block (reset IsUpgraded, RequestUpgradedStop, ReleaseOne, rethrow) and the new test named in h4. The test-running advice would exercise the change.

Clarity **3**: The main fix comes across: a failed flush now releases the slot. The script doesn't explain how it works. It leaves out why IsUpgraded is reset and that the normal-connection release moved after FlushAsync. It never mentions the test changes. A reviewer would not know to check the moved line.

Left out: The PR also moves ConnectionFeatures.Get<IDecrementConcurrentConnectionCountFeature>()?.ReleaseConnection() from before FlushAsync() to after it. A failed upgrade therefore keeps its normal MaxConcurrentConnections slot. The second new test, FailedUpgradeReleasesConcurrentConnectionSlot, checks this, and UpgradedConnectionsCountsAgainstDifferentLimit was changed to wait for UpgradeAsync to finish. The script omits all of it. It also never says why IsUpgraded is reset: to avoid a double release in OnRequestProcessingEnded.

