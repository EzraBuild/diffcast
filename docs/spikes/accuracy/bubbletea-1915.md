# charmbracelet/bubbletea#1915: feat: show images in views

shape: huge, files: 35, +3253 -45, hunks shown: 25, omitted: 31
narration words: 135
attempts: 2, cost: $0.611, time: 48s
first-pass problems: scene 1 (intro) sentence 2: the number 163 is not in the cited refs | scene 7 (test) item 4: `go test` is not in the cited refs. It does not appear in the PR.
final problems: none

**Summary:** Adds `View.Images`, which lets a Bubble Tea view show pictures. Bubble Tea detects what graphics the terminal supports and draws each picture with Kitty, Sixel, iTerm2 or colored half blocks. The renderer moves, hides and cleans up pictures, so programs never draw or delete them by hand.

## 1. intro: Images in Bubble Tea views / Pictures placed in cells, drawn automatically

- Views can now show pictures through a new `View.Images` field. _[h29, pr]_
- The linked issue asks for displaying images in the terminal. _[issue]_

## 2. overview: Where the change lives / Types, detection, encoding, renderer

- `image.go` defines the public types, and `image_detect.go` asks the terminal what it supports. _[h23, h24]_
- `image_render.go` encodes pictures; `cursed_renderer.go` places them in each frame. _[h25, h9]_

## 3. code: The Image type / Picture, key, position, box size

hunk h23, focus 43-66, 68-79

- Each `Image` has a picture, an optional `Key`, a cell position, and a box size. _[h23]_
- Set only `Width` or `Height`, and the other follows the aspect ratio. _[h23]_

## 4. code: Detection starts on demand / First view with images triggers it

hunk h35, focus 5-9

- The first view with images starts the support check through `startImageQuery`. _[h35]_
- Terminal replies, like `KittyGraphicsEvent` and `CellSizeEvent`, are routed to `imageReply` in the event loop. _[h32]_

## 5. code: Drawing inside the frame / Kitty deletes, Sixel timing in tmux

hunk h10, focus 4-10, 11-16

- Gone Kitty images are deleted only after the new text renders. _[h10]_
- Inside tmux with synchronized updates, Sixel images are drawn after the update ends. _[h10, h11]_

## 6. risks: What to double-check / Renderer behaviour and detection timing

- Most risks sit in the renderer and detection timing. _[h17, h24]_
  - item: `insertAbove` now erases the screen whenever images are drawn over text. _[h17]_
  - item: Inline frames with Sixel images can gain a spare row, which changes frame height. _[h5]_
  - item: If DA1 never answers, the image check waits `imageQueryTimeout` of 1 second. _[h24]_
  - item: Pictures are recognized by value, so drawing into an `*image.RGBA` won't refresh it unless `Key` is set. _[h23]_
  - item: `tutorials/go.mod` moves to Go `1.26.0` and bumps many dependencies. _[h56]_

## 7. test: How to test it / Example app plus golden files

- CI passes, and golden files cover every protocol. _[ci, h37]_
  - item: Run `go run ./image photo.png` in `examples`, in kitty, iTerm2, and a Sixel terminal. _[h21]_
  - item: Press the arrows, space, `a`, `e`, and `ctrl+z`, and check that nothing is left on screen. _[h21, pr]_
  - item: Try it in tmux with `allow-passthrough on`, and in a plain terminal for half blocks. _[h1]_
  - item: Review the `TestImagesCleanup` and `TestImagesOverText` golden files for each protocol. _[h37, h49]_
