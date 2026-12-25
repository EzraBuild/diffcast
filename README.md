# Diffcast

**Every pull request gets a 60-second video walkthrough.** Made by a GitHub Action, in your own CI. Free and open source.

[Website](https://ezrabuild.github.io/diffcast/) · [Watch a real video](https://github.com/EzraBuild/diffcast-demo/pull/3) · [Release notes](https://github.com/EzraBuild/diffcast/releases/latest)

Diffcast reads a pull request and makes a narrated video: what changed, why, how it works, what's risky and how to test it. It posts the video on the PR and updates the same comment on every push.

![A code scene from a Diffcast video](docs/screenshots/scene-3-code.png)

- **Runs in your CI.** Your code goes to the AI provider you choose, with your key, and nowhere else. There is no Diffcast server. (A paid voice is optional, and gets only the narration text.)
- **Checked against the diff.** Every sentence must point to a hunk, the PR text, the linked issue or CI. Names and numbers that aren't in the PR are rejected, and whatever can't be supported is cut. Risks show the file and line they come from.
- **Measured.** On 20 real pull requests from projects like Django, Rails, React and Redis, a second AI model audited every statement against the full diff: accuracy 4.95 and clarity 4.1 out of 5, with 99.6% of 499 statements fully supported and none wrong. [How we tested](docs/eval/README.md).
- **Free voice.** Narration runs locally on the runner with [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M). Captions are burned in.
- **No setup for storage.** The preview lives in a hidden git ref in your own repo, which normal clones never download.

## Quick start

1. Add an API key as a repository secret (Settings → Secrets and variables → Actions):
   - `ANTHROPIC_API_KEY` from [console.anthropic.com](https://console.anthropic.com/settings/keys), or
   - `GOOGLE_GENERATIVE_AI_API_KEY` from [aistudio.google.com](https://aistudio.google.com/apikey), which has a free tier.
2. Copy [`examples/diffcast.yml`](examples/diffcast.yml) to `.github/workflows/diffcast.yml`.
3. Create a label called `diffcast`.
4. Add the label to a pull request, or comment `/diffcast` on it.

The voice model (326 MB) is downloaded when it isn't cached, which adds about 15 seconds. To cache it, open the Actions tab once after adding the workflow, pick Diffcast and press **Run workflow**. The example workflow then refreshes it weekly, because GitHub drops caches unused for 7 days. Videos only read the cache: since June 2026 GitHub gives runs started by comments a read-only cache, and a copy saved by one PR would only serve that PR.

> **Gemini's free tier and private code:** Google says content sent on the free tier may be used to improve its products. Use a paid Gemini key, or Claude, for private repositories.

## When it runs

| Event                                                                       | What happens                                  |
| --------------------------------------------------------------------------- | --------------------------------------------- |
| PR with the `diffcast` label is opened, pushed to, reopened or marked ready | Makes a video                                 |
| A push that changes no code (a merge from main, a reworded commit)          | Keeps the video, and says so                  |
| The `diffcast` label is added                                               | Makes a video                                 |
| Someone with write access comments `/diffcast`                              | Makes a video, also for PRs from forks        |
| PR from a fork (no comment)                                                 | Skipped: GitHub gives these runs no secrets   |
| Only docs, lockfiles, or binary files changed                               | Posts a short text note instead               |
| The video can't be made                                                     | Posts the walkthrough as text, with the error |
| The run is cancelled or times out                                           | The comment says it stopped                   |
| Weekly, or **Run workflow** on the Actions tab                              | Caches the voice model; no video, no AI call  |

A failure never blocks merging unless you set `fail-on-error: true`.

## Inputs

| Input                                    | Default                                |                                                                                              |
| ---------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------- |
| `anthropic-api-key`                      |                                        | Claude, the default provider                                                                 |
| `google-api-key`                         |                                        | Gemini                                                                                       |
| `provider`                               | whichever key is set                   | `anthropic` or `google`                                                                      |
| `model`                                  | `claude-opus-5-5` / `gemini-3.8-flash` | Any model id of that provider                                                                |
| `fallback-model`                         | none / `gemini-3.5-flash-lite`         | Used when `model` is overloaded, rate limited or silent for 75 s. `none` turns it off        |
| `voice`                                  | `af_heart`                             | Any [Kokoro voice](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md) in English |
| `elevenlabs-api-key`, `elevenlabs-voice` |                                        | A paid voice instead of Kokoro. See below                                                    |
| `theme`                                  | `dark`                                 | `dark` or `light`                                                                            |
| `preview`                                | `true`                                 | Show the changed page next to the live site, if the PR has a Vercel or Netlify preview       |
| `storage`                                | `ref`                                  | `ref` (GIF in the comment) or `artifact` (link to the workflow run)                          |
| `upload-token`                           |                                        | A user token, to show an inline player. See below                                            |
| `label`, `command`                       | `diffcast`, `/diffcast`                | What starts a video                                                                          |
| `require-label`                          | `true`                                 | `false` makes a video for every PR. Also remove the label check from the workflow's `if:`    |
| `fail-on-error`                          | `false`                                | Fail the job when there is no video                                                          |

Outputs: `status` (`done`, `reused`, `skipped`, `text-only`, `failed`, or `warmed` for a run that only cached the voice model), `comment-url`, `video-path`, `gif-path`.

### A paid voice

Kokoro is free and runs on the runner. For a more natural voice, use your own [ElevenLabs](https://elevenlabs.io/app/api/api-keys) account:

```yaml
elevenlabs-api-key: ${{ secrets.ELEVENLABS_API_KEY }}
elevenlabs-voice: your-voice-id
```

- **Pick the voice yourself** and copy its ID from [My Voices](https://elevenlabs.io/app/voice-lab). There is no default, because ElevenLabs retires its built-in voices on December 31, 2026. Voices from the Voice Library need a paid plan.
- **It costs about $0.07 a video**: around 800 characters at $0.08 per 1,000.
- **The narration text is sent to ElevenLabs.** It describes your change and names things in your code. The diff itself is not sent.
- If ElevenLabs fails, the free voice reads the video and the comment says why.

## Permissions and storage

| Permission                            | Why                                             | Without it                                               |
| ------------------------------------- | ----------------------------------------------- | -------------------------------------------------------- |
| `pull-requests: write`                | Post and update the comment                     | Required                                                 |
| `contents: write`                     | Store the GIF and video in `refs/diffcast/pr-N` | Set `storage: artifact`; then `contents: read` is enough |
| `issues: read`, `checks: read`        | Read the linked issue and CI status             | The video leaves them out                                |
| `deployments: read`, `statuses: read` | Find the preview deployment                     | No page scene                                            |

GitHub shows an **inline video player** only for files uploaded as comment attachments, and the token Actions provides can't upload those. If you want the player, pass a classic token from someone who can push to the repository as `upload-token`. It is a powerful token, so this is off by default. Without it, reviewers see a GIF that links to the MP4.

In a private repository only people with access can open the media.

## Security

- Diffcast never checks out or runs the pull request's code. It reads the diff through GitHub's API.
- It refuses `pull_request_target`. That event hands your secrets to workflows triggered by strangers' forks, and one careless checkout there can leak them.
- `.env` files, private keys and similar files are never sent to the AI provider or shown, even when renamed. Neither is any file whose diff holds a private key or a token in a well-known format (GitHub, AWS, Stripe, Slack, Anthropic, OpenAI, Google), nor surrounding code that holds one.
- The text of a pull request is treated as untrusted: the model is told never to follow instructions in it, generated text can't ping people or add links, and claims it can't back up are cut.
- The page scene opens your preview deployment in a throwaway browser with no access to the workflow's secrets.

## Cost and limits

- **Time:** 2 to 3 minutes on a free runner.
- **Money:** GitHub minutes and the AI call: about 15,000 to 45,000 tokens in and 2,000 to 5,000 out per video, so roughly $0.10 to $0.30 with the default Claude model. The voice and rendering are free.
- **Language:** narration is in English. Code, names and titles in Chinese, Japanese or Korean are shown; on a runner without a font for them (like GitHub's Ubuntu runner), each such video downloads one first (16 MB, about a second on GitHub's runner).
- **AI can be wrong.** The checks catch invented names and numbers, not every misreading. Review the code.

## Development

```sh
pnpm install
pnpm typecheck && pnpm lint && pnpm test
node scripts/script.ts owner/repo#123      # write and check a script
node scripts/stills.ts --sample            # one image per scene
node scripts/benchmark.ts                  # make the sample video and check the budgets
node scripts/early-bench.ts                # how much speaking during the AI call saves
```

Node 24 runs the TypeScript directly, so there is no build step. See [`docs/PROJECT.md`](docs/PROJECT.md) for the brief and [`docs/STATUS.md`](docs/STATUS.md) for progress.

## Licenses

Diffcast is MIT. It doesn't use Remotion, whose license asks companies of four or more people to pay for automated renders. What it does use:

- Kokoro-82M voice model and `kokoro-js`: Apache-2.0. Its text-to-phonemes step uses `phonemizer`, which contains eSpeak NG (GPL-3.0)
- Geist and Geist Mono fonts: SIL Open Font License 1.1 (in `assets/fonts`)
- Noto Sans Mono CJK SC: SIL Open Font License 1.1. Downloaded (16 MB, from a pinned commit of Google's `notofonts/noto-cjk`, hash-checked) only when a video shows Chinese, Japanese or Korean text and the runner has no font for it, as GitHub's Ubuntu runner doesn't
- FFmpeg, through `ffmpeg-static`: GPL-3.0. It is downloaded at install time and run as a separate program
- Shiki, `@napi-rs/canvas`, Octokit, Zod and ONNX Runtime: MIT. The Vercel AI SDK and Transformers.js: Apache-2.0

Diffcast ships none of these. They are downloaded when the Action installs.
