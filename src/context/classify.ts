import type { FileKind, SkipReason } from "./types.ts";

const LOCKFILES = new Set([
  "package-lock.json",
  "npm-shrinkwrap.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "cargo.lock",
  "go.sum",
  "poetry.lock",
  "pipfile.lock",
  "uv.lock",
  "composer.lock",
  "gemfile.lock",
  "podfile.lock",
  "packages.lock.json",
  "flake.lock",
  "mix.lock",
  "pubspec.lock",
]);

const BINARY_EXT =
  /\.(png|jpe?g|gif|webp|avif|ico|bmp|tiff?|psd|pdf|zip|gz|tgz|bz2|xz|7z|rar|jar|war|woff2?|ttf|otf|eot|mp3|mp4|mov|webm|wav|ogg|flac|exe|dll|so|dylib|a|o|class|pyc|wasm|bin|dat|db|sqlite3?|onnx|pt|ckpt)$/i;

// build/ and out/ only at the root: deeper down they are often real code (go/build, src/build).
const GENERATED =
  /^(build|out)\/|(^|\/)(dist|coverage|\.next|\.nuxt|__generated__|generated)\/|\.min\.(js|css)$|\.map$|\.snap$|(^|\/)__snapshots__\/|_pb2(_grpc)?\.py$|\.pb\.go$|\.pb\.(cc|h)$|\.g\.dart$|\.designer\.cs$|(^|\/)CHANGELOG\.md$/i;

const VENDORED = /(^|\/)(vendor|node_modules|third_party|third-party|\.yarn|bower_components)\//i;

const SENSITIVE_FILE =
  /(^|\/)(\.env(\.(?!example$|sample$|template$)[^/]+)?|\.npmrc|\.pypirc|\.netrc|id_(rsa|dsa|ecdsa|ed25519)|credentials(\.json)?|service-account[^/]*\.json)$|\.(pem|key|p12|pfx|keystore|jks)$/i;

/** Why a file should be listed but not narrated, or undefined to keep it. */
export function skipReason(path: string): SkipReason | undefined {
  const base = path.split("/").pop()?.toLowerCase() ?? "";
  if (SENSITIVE_FILE.test(path)) return "sensitive";
  if (LOCKFILES.has(base) || base.endsWith(".lock")) return "lockfile";
  if (BINARY_EXT.test(path)) return "binary";
  if (VENDORED.test(path)) return "vendored";
  if (GENERATED.test(path)) return "generated";
  return undefined;
}

export function fileKind(path: string): FileKind {
  const p = path.toLowerCase();
  if (p.startsWith(".github/") || p.includes(".gitlab-ci") || p.includes(".circleci/")) return "ci";
  if (
    /(^|\/)(tests?|__tests__|spec|specs|testdata|fixtures)\//.test(p) ||
    /[._-](test|spec)\.[a-z]+$/.test(p) ||
    /_test\.(go|py|rb|exs?)$/.test(p) ||
    /(^|\/)test_[^/]+\.py$/.test(p)
  )
    return "test";
  // Text files that configure a build or list dependencies are not documentation.
  if (/(^|\/)(requirements[^/]*|constraints[^/]*|cmakelists)\.txt$/.test(p)) return "config";
  if (/\.(md|mdx|rst|txt|adoc|[1-9])$/.test(p) || p.startsWith("docs/") || p.includes("/docs/"))
    return "docs";
  if (
    /\.(json|ya?ml|toml|ini|cfg|conf|env\.example|properties|xml|lock)$/.test(p) ||
    /(^|\/)(dockerfile|makefile|\.editorconfig|\.gitignore|\.gitattributes)$/.test(p)
  )
    return "config";
  if (/\.[a-z0-9]+$/.test(p)) return "source";
  return "other";
}

const LANGS: Record<string, string> = {
  ts: "typescript",
  tsx: "tsx",
  mts: "typescript",
  cts: "typescript",
  js: "javascript",
  jsx: "jsx",
  mjs: "javascript",
  cjs: "javascript",
  py: "python",
  go: "go",
  rs: "rust",
  rb: "ruby",
  java: "java",
  kt: "kotlin",
  kts: "kotlin",
  swift: "swift",
  cs: "csharp",
  cpp: "cpp",
  cc: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  h: "c",
  c: "c",
  php: "php",
  scala: "scala",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  ps1: "powershell",
  sql: "sql",
  css: "css",
  scss: "scss",
  less: "less",
  html: "html",
  vue: "vue",
  svelte: "svelte",
  astro: "astro",
  md: "markdown",
  mdx: "mdx",
  json: "json",
  yml: "yaml",
  yaml: "yaml",
  toml: "toml",
  xml: "xml",
  graphql: "graphql",
  gql: "graphql",
  dart: "dart",
  ex: "elixir",
  exs: "elixir",
  lua: "lua",
  zig: "zig",
  tf: "hcl",
  proto: "proto",
  dockerfile: "docker",
};

/** Shiki language id for a path, or "text". */
export function languageOf(path: string): string {
  const base = path.split("/").pop()?.toLowerCase() ?? "";
  if (base === "dockerfile") return "docker";
  if (base === "makefile") return "make";
  const ext = base.includes(".") ? base.split(".").pop() : undefined;
  return (ext && LANGS[ext]) || "text";
}
