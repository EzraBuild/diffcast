# grafana/grafana#138989: Provisioning: Add a devenv Gitea block and a Git Sync bootstrap example

**Summary:** Adds a local Gitea docker block and a Git Sync bootstrap configuration to develop Git Sync locally.

## 1. intro: Add Gitea block and Git Sync / Local Git server and Grafana provisioning configuration

- This pull request adds a local Gitea block and a Git Sync bootstrap example. _[pr]_
- All 91 CI tests passed successfully. _[ci]_

## 2. overview: Changes spread across docker and setup / New Gitea container block, repository configuration, and setup script

- The changes introduce a Gitea docker block, a provisioning configuration, and updates to `devenv/setup.sh`. _[commits, pr]_

## 3. code: Gitea Docker Compose Block / Starts Gitea and backgrounds the seed script

On screen: h5, rows 1-6

- The `gitea` docker-compose block starts Gitea on port 3002 and runs the seed script in the background. _[h5]_

## 4. code: Provisioning Gitea Repository / Declares the git repository configuration

On screen: h16, rows 7-15

- `repository.json` declares a `git` repository pointing at the local Gitea instance. _[h16]_

## 5. code: Setup Script Additions / Adds `provisioningGitea` and ini validation

On screen: h18, rows 18-30

- `setup.sh` gains `provisioningGitea` to symlink `devenv/provisioning-gitea.ini` after checking Gitea reachability. _[h18]_

## 6. risks: Reviewer Checkpoints / Mutual exclusion and ini settings

- Ensure that `allow_insecure` is explicitly enabled for token authentication over HTTP. _[h13]_
  - (shown) `allow_insecure = true` is set in `devenv/provisioning-gitea.ini` to permit token authentication over HTTP. _[h13]_
  - (shown) Only one `bootstrap_path` can be set at a time, making it mutually exclusive with the bootstrap example. _[h3, h15]_

## 7. test: Testing Steps / Commands to run the new Gitea block

- Start the Gitea source block, apply the provisioning script, and run Grafana. _[pr]_
  - (shown) Run `make devenv sources=gitea` to start Gitea on port 3002. _[pr]_
  - (shown) Run `cd devenv && ./setup.sh provisioning-gitea` to apply the provisioning configuration. _[pr]_
  - (shown) Run `make run` to start Grafana and verify Git Sync. _[pr]_

---

# Judge

Accuracy **4**: Nothing is wrong. Two statements are imprecise: the reachability check in setup.sh only warns and does not gate the symlink, and make run needs the repo root.

Clarity **3**: The what comes across and the test steps are clear. The script does not explain how seeding or the auth works, and it does not say the PR is untested end to end, so the reviewer has little on where to look first.

Left out: The PR is a draft that has not been run end to end (Docker would not start for the author, and the checklist item is unchecked). The script also omits the main design choices: seeding runs inside the container, and the token is the user's password.

- **imprecise** (5.title) "Setup Script Additions / Adds `provisioningGitea` and ini validation"
  Setup adds provisioningGitea plus requireCustomIniSlot and requireOrgOne guards, and undev handling; 'ini validation' is loose but roughly fits.
- **imprecise** (5.said1) "`setup.sh` gains `provisioningGitea` to symlink `devenv/provisioning-gitea.ini` after checking Gitea reachability."
  In h18 provisioningGitea checks Gitea reachability but only warns, and the symlink is created regardless. It also runs the slot and org-1 checks first. 'After checking' implies a gate.
- **imprecise** (7.shown3) "Run `make run` to start Grafana and verify Git Sync."
  make run must be run from the repo root (cd .. first), not from devenv. The step is otherwise valid.
