import { createCanvas, loadImage } from "@napi-rs/canvas";

const WIDTH = 720;
/** Ignores the faint differences of animations, gradients and font smoothing. */
const TOLERANCE = 40;

/** Share of the page, 0 to 1, where a person would see a difference. */
export async function visibleChange(a: Buffer, b: Buffer): Promise<number> {
  const [x, y] = await Promise.all([loadImage(a), loadImage(b)]);
  const scale = WIDTH / x.width;
  const height = Math.round(Math.max(x.height, y.height) * scale);
  const pixels = [x, y].map((image) => {
    const ctx = createCanvas(WIDTH, height).getContext("2d");
    // Where one page is longer, the rest of the other is blank and counts as different.
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, WIDTH, height);
    ctx.drawImage(image, 0, 0, WIDTH, Math.round(image.height * scale));
    return ctx.getImageData(0, 0, WIDTH, height).data;
  });
  const [p, q] = pixels;
  if (!p || !q) return 0;
  let changed = 0;
  for (let i = 0; i < p.length; i += 4) {
    const d = Math.max(
      Math.abs((p[i] ?? 0) - (q[i] ?? 0)),
      Math.abs((p[i + 1] ?? 0) - (q[i + 1] ?? 0)),
      Math.abs((p[i + 2] ?? 0) - (q[i + 2] ?? 0)),
    );
    if (d > TOLERANCE) changed++;
  }
  return changed / (p.length / 4);
}
