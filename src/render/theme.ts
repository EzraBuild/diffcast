/** Visual constants for every frame. Follows the design language in CLAUDE.md. */
export const VIDEO = {
  width: 1920,
  height: 1080,
  fps: 30,
} as const;

export const COLORS = {
  bg: "#050505",
  panel: "#0A0A0A",
  fg: "#FAFAFA",
  muted: "#A1A1A1",
  dim: "#6B6B6B",
  hairline: "#262626",
  grid: "#121212",
  tick: "#3A3A3A",
  accent: "#FF6A1A",
  addBg: "rgba(46, 160, 67, 0.18)",
  addFg: "#3FB950",
  delBg: "rgba(248, 81, 73, 0.16)",
  delFg: "#F85149",
  focusDim: "rgba(5, 5, 5, 0.62)",
} as const;

export const FONTS = {
  sans: "Geist",
  mono: "Geist Mono",
} as const;
