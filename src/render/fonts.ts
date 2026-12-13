import { fileURLToPath } from "node:url";
import { GlobalFonts } from "@napi-rs/canvas";
import { FONTS } from "./theme.ts";

let registered = false;

/** Registers Geist and Geist Mono from assets/fonts (SIL Open Font License). */
export function registerFonts(): void {
  if (registered) return;
  const faces: Array<[string, string, number]> = [
    ["Geist-Regular.ttf", FONTS.sans, 400],
    ["Geist-Medium.ttf", FONTS.sans, 500],
    ["Geist-SemiBold.ttf", FONTS.sans, 600],
    ["GeistMono-Regular.ttf", FONTS.mono, 400],
    ["GeistMono-Medium.ttf", FONTS.mono, 500],
  ];
  for (const [file, family, weight] of faces) {
    const path = fileURLToPath(new URL(`../../assets/fonts/${file}`, import.meta.url));
    const key = GlobalFonts.registerFromPath(path, family, { weight });
    if (!key) throw new Error(`Could not load font ${file}`);
  }
  registered = true;
}
