# pallets/flask#6096: Fix `.partition(":")` usage on potential IPv6 addresses

shape: normal, files: 4, +23 -5, hunks shown: 7, omitted: 0
narration words: 143
attempts: 2, cost: $0.244, time: 35s
first-pass problems: scene 2 (overview) sentence 1: `SERVER_NAME` is not in the cited refs. It does not appear in the PR. | scene 3 (code) sentence 2: `[::1]` is not in the cited refs. It appears elsewhere: cite that hunk. | scene 4 (code) sentence 1: `int()` is not in the cited refs. It does not appear in the PR. | scene 6 (risks) item 1: `SERVER_NAME` is not in the cited refs. It does not appear in the PR. | scene 6 (risks) item 1: `urlsplit().port` is not in the cited refs. It does not appear in the PR. | scene 6 (risks) item 1: `int()` is not in the cited refs. It does not appear in the PR.
final problems: none

**Summary:** Replaces two `.partition(":")` calls that break on IPv6 addresses with `urlsplit`-based parsing, in `run` server name handling and in the test client's `session_transaction`. Fixes issue #6093 and adds IPv6 test cases.

## 1. intro: IPv6-safe host parsing / Replacing partition with urlsplit

- Two places split a host on `":"` with `.partition`, which breaks on IPv6 addresses. _[pr]_
- Both now parse the host with `urlsplit` instead. _[h2, h5]_

## 2. overview: Two fixes, two tests / App, test client, and their tests

- `app.py` changes how `run` parses `server_name`, and `testing.py` changes `session_transaction`. _[h2, h5]_
- `test_basic.py` and `test_testing.py` each add an IPv6 case. _[h6, h7]_

## 3. code: Server name parsing in run / src/flask/app.py

hunk h2, focus 4-7

- The server name is wrapped as `//{server_name}` and passed to `urlsplit`. _[h2]_
- Host and port now come from the result's `hostname` and `port`. _[h2]_

## 4. code: Port is already an int / Explicit None check replaces truthiness

hunk h3, focus 4-7

- `sn_port` is assigned directly, so the `int(sn_port)` conversion goes away. _[h3]_
- The check becomes `sn_port is not None`, and the `t.cast` around `host` is also dropped. _[h3, h4]_

## 5. code: Session cookies on IPv6 / src/flask/testing.py

hunk h5, focus 4-5

- `session_transaction` now takes the hostname from `urlsplit` of `host_url`. _[h5]_
- It falls back to `"localhost"` when no hostname is found. _[h5]_

## 6. risks: What to double-check / 

- Check that malformed ports still fail clearly, and that the `"localhost"` fallback is right. _[h2, h3, h5]_
  - item: A malformed port in `server_name` is now parsed by `urlsplit` instead of `int(sn_port)`. _[h2, h3]_
  - item: Removing `t.cast(str, host)` may affect type checking on the `run_simple` call. _[h4]_
  - item: The `"localhost"` fallback changes the cookie domain when the hostname is empty. _[h5]_

## 7. test: How to verify / 

- Run the new `[::1]:8080` config case and `test_session_transaction_ipv6`. _[h6, h7]_
- The session test expects the value `42` to come back from an IPv6 base URL. _[h7]_
  - item: Run `test_run_from_config` with the new `[::1]:8080` case. _[h6]_
  - item: Run `test_session_transaction_ipv6` using `http://[::1]:8000/`. _[h7]_
  - item: Confirm the full suite passes, as CI shows 14 checks green. _[ci]_
