# Diffcast

Every pull request gets a 60-second narrated video walkthrough.

Before any work, read `PROJECT.md` (after setup it lives at `docs/PROJECT.md`). It is the product brief: what to build, why, the v1 scope, the hard parts and the definition of done.

## Working with Ezra

- Ezra is the founder and the only person on this project. Keep answers short and plain. When something is finished, give a short report: what changed, the evidence, what is still risky.
- Work on your own until v1 is done. Stop and ask only when a decision is truly Ezra's (money, naming, making something public) or when a spike shows the idea can't work well.
- Don't make the repo public, publish a release, deploy to production, or post anywhere until Ezra says so.
- Never ask for secrets in chat. Read them from `.env.local` and tell Ezra which keys to add and where to get them. Use free tiers.
- Before using any library, API or model, check its current docs. Never invent an API.

## Repo setup (first session only)

1. Create the private repo: `gh repo create EzraBuild/diffcast --private --source . --remote origin`.
2. `main` is the default branch. Make the first commit on `main` with only `README.md`, `.gitignore`, `.env.example`, `CLAUDE.md` and `docs/PROJECT.md` (move `PROJECT.md` into `docs/`). After that, never push to `main` directly.
3. Turn the v1 scope in `docs/PROJECT.md` into GitHub issues under a `v1` milestone, in build order. The first issue sets up CI, the checks and `scripts/merge`.

## Push and commit rules

1. **Issue first:** open a GitHub issue before writing code.
2. **Branch:** name it `<issue#>-<name>` (like `12-cursor-render`) and cut it from an up-to-date `main`.
3. **One issue per PR.**
4. **Commit as Ezra:** `git -c user.name=EzraBuild -c user.email=ibxbit@gmail.com commit`. Never add a Claude co-author line, a "Generated with Claude Code" line, or any other AI attribution to commits, PRs or issues.
5. **Stage exact files only** (`git add <paths>`, never `git add -A` or `git add .`). Never commit secrets, `.env*` files (except `.env.example`), local-only config, build output or large test media.
6. **PR body:** Summary, Evidence (test output, screenshots or GIFs), Merge Danger (what could break, migrations, rollback), ending with `Closes #N`.
7. **Run checks before merging:**
   - every package's typecheck (for a pnpm monorepo: `pnpm -r --no-bail typecheck`; for .NET: `dotnet build -warnaserror`)
   - lint and format (`dotnet format --verify-no-changes` for .NET)
   - unit tests
   - the browser or end-to-end tests that cover the change
   - for desktop apps: build the installer and smoke-test it
8. **Merge with the script:** `scripts/merge` (create it in the first issue). It waits for every PR check to pass (`gh pr checks --watch --fail-fast`, plus the Vercel build if the project deploys there), squash-merges (`gh pr merge --squash --delete-branch`), switches to `main`, pulls and deletes the local branch.
9. **Production database changes:** run an additive migration on production before merging the code that needs it. Never put a destructive migration in the same PR as the code.
10. **Commit after each finished task.**

## Quality bar

- Correctness first. Nothing fails silently. Design every state: empty, loading, error, offline and edge cases.
- Keep it working at every step. Small PRs.
- Verify in the real thing. For web UIs, use Claude in Chrome at 1440, 1024 and 390px with a clean console. For desktop apps, run them. Save screenshots to `docs/screenshots/`.
- Make it accessible: keyboard use, visible focus, contrast and labels.
- Meet the performance budgets in `docs/PROJECT.md`.
- Keep `docs/STATUS.md` current: done, not done, risks, what Ezra must do himself.

## Design language (any UI, including the landing page)

Near-black (#050505) with white text, plus a light theme. Mostly monochrome with one accent colour for this product. Geist and Geist Mono. 1px hairline borders and visible grid lines with small crosshair or tick marks. Small uppercase mono labels and numbered sections. Two-tone headlines, with the second phrase dimmed. Show the real product UI on the landing page instead of mockups. No stock gradients, no emoji in the UI, no lorem ipsum. Before designing, open these reference sites in Claude in Chrome: https://ebb.justsee.me/, https://doorknock.justsee.me/, https://aura.justsee.me/ and https://atlasops-two.vercel.app/incidents.
