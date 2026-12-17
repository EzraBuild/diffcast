# X drafts

Attach the demo MP4 to the first post of either version.

**Single post**

Every pull request gets a 60-second video walkthrough, made automatically by a GitHub Action. Free and open source.

github.com/EzraBuild/diffcast

**Thread**

1. Every pull request gets a 60-second video walkthrough, made automatically by a GitHub Action. Free and open source. [video]

2. It runs in your own CI. Your code goes to the AI provider you pick, with your key, and nowhere else. The voice runs locally on the runner's CPU.

3. The hard part is not making things up. Every sentence must cite a hunk, and names and numbers are checked against it. What can't be backed up gets cut.

4. I tested it on 20 real PRs from Django, Rails, React, Redis, Deno and others. A second model audited every statement against the full diff. 497 of 499 held up fully, none were wrong.

5. Label a PR "diffcast" or comment /diffcast. MIT. github.com/EzraBuild/diffcast
