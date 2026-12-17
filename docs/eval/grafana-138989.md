# grafana/grafana#138989: Provisioning: Add a devenv Gitea block and a Git Sync bootstrap example

**Summary:** Adds a devenv Docker block that runs and seeds a local Gitea server, plus a `./setup.sh provisioning-gitea` example that declares a Git Sync repository over it through `bootstrap_path`. The existing bootstrap example uses a local repository and never exercises Git; this one gives developers a git-backed instance without setting up a remote by hand.

## 1. intro: Git Sync against local Gitea / A seeded Git server for devenv

- Grafana's devenv gains a local Gitea server and config pointing Git Sync at it. _[pr]_
- The existing bootstrap example uses a local repository, so it never exercises Git. _[pr]_

## 2. overview: Server, declaration, setup / How the change is spread out

- A docker block runs and seeds Gitea, `provisioning-gitea` declares the repository, and `setup.sh` links the config. _[h5, h16, h18]_

## 3. code: Seeding survives restarts / Existing history is left alone

On screen: h12, rows 1-5, 6-6, 14-22

- `seed.sh` leaves a repository with history alone. _[h12]_
- An empty one gets its first push retried. _[h12]_
- The push sends a copy of the seed folder, because the mount is read-only. _[h12]_

## 4. code: Two settings Git Sync needs / Plain http and loopback URLs

On screen: h13, rows 10-11, 13-14

- The ini sets `allow_insecure`, because a token over http is otherwise rejected. _[h13]_
- `allowed_git_urls` permits the loopback hosts. _[h13]_

## 5. code: One custom.ini at a time / A shared guard for both examples

On screen: h17, rows 6-24, 27-33

- `requireCustomIniSlot` stops setup when `custom.ini` is already something other than the example's own link. _[h17]_

## 6. risks: What to check / Error advice, exposure, test coverage

- For an unrelated symlink, setup now suggests `undev`, but the README says `undev` leaves it untouched. _[h17, h3]_
  - (shown) Unrelated `custom.ini` symlink: setup says run `undev`, which the README says leaves it untouched. _[h17, h3]_
  - (shown) Port mapping `3002:3000` sets no host address, and the seeded admin password is fixed. _[h5, h11]_
  - (shown) The diff adds no automated tests for `seed.sh` or the refactored `setup.sh` guards. _[h11, h12, h17, h18]_

## 7. test: Try it locally / Seed, link, run, then edit

- To test, start Gitea, run setup, then start Grafana. _[pr, h14]_
  - (shown) Run `make devenv sources=gitea` and wait for `[gitea-seed] ready` in the container log. _[h4, pr]_
  - (shown) From `devenv`, run `./setup.sh provisioning-gitea`, then `make run` from the repository root. _[h14, pr]_
  - (shown) Edit a synced dashboard in Grafana and confirm the commit appears in Gitea. _[h3, h15]_

---

# Judge

Accuracy **5**: Each statement matches the hunks. That includes the undev advice versus the README's claim, the ini settings, the seed idempotency logic, and the test steps.

Clarity **4**: The what, why and where to look are clear. Two gaps remain. The script doesn't say that auth uses the user's password as the token. It also never says the change hasn't been verified end to end.

Left out: The PR is marked draft and has not been run end to end. Docker failed on the author's machine, so the seed has never actually executed. The video never says this, and a reviewer would want to know it.

