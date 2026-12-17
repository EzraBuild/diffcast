# Show HN draft

**Title:** Show HN: Diffcast – Every pull request gets a 60-second video walkthrough

**URL:** https://github.com/EzraBuild/diffcast

**Text:**

Diffcast is a GitHub Action. Label a PR, or comment /diffcast, and two or three minutes later there's a narrated video on it: what changed, why, how it works, what's risky, how to test it.

I built it because reading a large diff cold is slow, and nobody records a Loom for every PR.

How it works:

- It reads the PR through the API (never checks the code out), ranks the hunks, and asks Claude or Gemini for a script as JSON, with your key.
- Every sentence has to cite a hunk, the PR text, the linked issue or CI. Code checks that the names and numbers in it really appear there. What fails goes back for repair, and what still fails is cut. On first drafts this regularly catches things the model made up.
- The voice is Kokoro, an 82M model that runs on the runner's CPU. Frames are drawn with a canvas and piped into FFmpeg. No browser, and no Remotion, because its license would make companies of 4+ people pay for CI renders.
- The GIF and MP4 go into a hidden git ref in your repo, so there's no bucket to set up and clones don't get heavier.

Does it tell the truth? I ran it on 20 recent PRs picked by a rule (Django, Rails, React, Redis, Deno and others) and had a different model audit every statement against the full diff: accuracy 4.95 and clarity 4.1 out of 5. Of 499 statements, 497 were fully supported, 2 imprecise, none wrong. To check the auditor, I planted 18 subtle mistakes; it caught all 18. The scripts, verdicts and code are in the repo.

What it doesn't do well:

- GitHub only shows an inline player for comment attachments, and the Actions token can't upload those. By default you get a GIF that links to the MP4.
- 60 seconds is short. On a huge PR it picks, and says so in the file list.
- English only. AI can still be wrong, so it's a way into the review, not a replacement for it.

It's MIT. I'd like to hear where it gets your PRs wrong.

---

Notes for Ezra:

- There are about ten other "PR to video" tools from 2026 (`docs/COMPETITION.md`). Expect "how is this different from X". The short answer: it runs entirely in your CI, it checks its claims, and it's free for a team of any size.
- Post on a weekday morning US time, and be around to answer for the first few hours.
