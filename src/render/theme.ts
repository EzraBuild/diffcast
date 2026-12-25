/** Visual constants for every frame. Follows the design language in CLAUDE.md. */
export const VIDEO = { width: 1920, height: 1080, fps: 30 } as const;

export type ThemeName = "dark" | "light";

export interface Palette {
  bg: string;
  panel: string;
  fg: string;
  muted: string;
  dim: string;
  hairline: string;
  tick: string;
  accent: string;
  addBg: string;
  addFg: string;
  delBg: string;
  delFg: string;
  /** Laid over code outside the focused rows. */
  veil: string;
  shiki: "github-dark-default" | "github-light-default";
}

export const PALETTES: Record<ThemeName, Palette> = {
  dark: {
    bg: "#050505",
    panel: "#0A0A0A",
    fg: "#FAFAFA",
    muted: "#A3A3A3",
    dim: "#7D7D7D",
    hairline: "#242424",
    tick: "#5C5C5C",
    accent: "#FF6A1A",
    addBg: "rgba(46, 160, 67, 0.18)",
    addFg: "#3FB950",
    delBg: "rgba(248, 81, 73, 0.16)",
    delFg: "#F85149",
    veil: "rgba(10, 10, 10, 0.66)",
    shiki: "github-dark-default",
  },
  light: {
    bg: "#FAFAFA",
    panel: "#FFFFFF",
    fg: "#0A0A0A",
    muted: "#525252",
    dim: "#737373",
    hairline: "#DEDEDE",
    tick: "#8F8F8F",
    accent: "#C2410C",
    addBg: "rgba(46, 160, 67, 0.14)",
    addFg: "#1A7F37",
    delBg: "rgba(248, 81, 73, 0.12)",
    delFg: "#CF222E",
    veil: "rgba(255, 255, 255, 0.70)",
    shiki: "github-light-default",
  },
};

/** `cjk` draws Chinese, Japanese and Korean, which Geist lacks. It is loaded only when needed. */
export const FONTS = { sans: "Geist", mono: "Geist Mono", cjk: "Noto Sans Mono CJK SC" } as const;

/**
 * A canvas font string. The CJK family comes second, so it draws only the glyphs Geist
 * lacks; when it isn't loaded the system's fonts are tried, as before.
 */
export const font = (weight: number, size: number, kind: "sans" | "mono" = "sans"): string =>
  `${weight} ${size}px "${FONTS[kind]}", "${FONTS.cjk}"`;

/** The grid every scene sits on. */
export const LAYOUT = {
  railL: 120,
  railR: 1800,
  /** Content edges, 40px inside the rails. */
  x: 160,
  w: 1600,
  headerH: 88,
  headlineY: 182,
  contentY: 236,
  contentH: 640,
  captionY: 908,
} as const;
