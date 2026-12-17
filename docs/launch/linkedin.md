# LinkedIn draft

Attach the demo MP4.

---

Reading a large pull request cold takes real effort. Recording a walkthrough for every one doesn't happen.

So I built Diffcast, a free and open source GitHub Action. Add a label to a pull request, and a few minutes later there is a 60-second narrated video on it: what changed, why, how it works, what's risky and how to test it.

Two things mattered most to me:

It stays in your CI. Your code goes only to the AI provider you choose, with your own key. The voice runs on the build machine.

It doesn't make things up. Every sentence has to point to a line in the diff or the PR text. Claims it can't support are cut before anyone hears them. On 20 real pull requests from projects like Django, Rails and React, a second AI model checked all 499 statements against the code: 497 held up fully, and none were wrong.

It helps reviewers start faster, and it helps you explain a change to someone who doesn't read code all day. It doesn't replace the review.

Link in the comments.
