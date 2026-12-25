import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatContext } from "../src/context/format.ts";
import { videoTexts } from "../src/pipeline.ts";
import {
  CJK_FONT,
  cjkChars,
  cjkFont,
  gitBlobHash,
  registerFonts,
  systemDraws,
} from "../src/render/fonts.ts";
import { font } from "../src/render/theme.ts";
import { sampleContext, sampleScript } from "./fixtures/sample.ts";

afterEach(() => vi.unstubAllGlobals());

describe("cjkChars", () => {
  it("finds Chinese, Japanese, Korean and their punctuation, once each", () => {
    const code = "fail('用户名不能为空，请重新输入'); // ログイン 로그인 用户";
    const found = cjkChars([code, "plain ascii, émoji-free"]);
    expect(found).toEqual(
      [..."用户名不能为空，请重新输入ログイン로그인"].filter((c, i, a) => a.indexOf(c) === i),
    );
    expect(cjkChars(["const a = 1; // café → naïve"])).toEqual([]);
  });
});

describe("font", () => {
  it("lists the CJK font after Geist, which leaves Latin text unchanged", () => {
    expect(font(500, 20, "mono")).toBe('500 20px "Geist Mono", "Noto Sans Mono CJK SC"');
    registerFonts();
    const draw = (f: string) => {
      const c = createCanvas(300, 60);
      const ctx = c.getContext("2d");
      ctx.font = f;
      ctx.fillText("checkLogin(ip) -> 429", 4, 40);
      return Buffer.from(c.data()).toString("base64");
    };
    expect(draw(font(400, 24, "mono"))).toBe(draw('400 24px "Geist Mono"'));
    expect(draw(font(600, 24))).toBe(draw('600 24px "Geist"'));
  });
});

describe("systemDraws", () => {
  it("tells drawn characters from empty boxes", () => {
    expect(systemDraws(["a", "Z"])).toBe(true);
    // Unassigned code points: no font has them.
    expect(systemDraws(["a", "\u0379"])).toBe(false);
  });
});

describe("gitBlobHash", () => {
  it("matches git hash-object", () => {
    expect(gitBlobHash(new TextEncoder().encode("hello\n"))).toBe(
      "ce013625030ba8dba906f756967f9e9ca394464a",
    );
  });
});

describe("cjkFont", () => {
  const bytes = new TextEncoder().encode("not really a font");
  const source = { ...CJK_FONT, url: "https://fonts.test/x.otf", blob: gitBlobHash(bytes) };
  const temp = () => mkdtemp(join(tmpdir(), "diffcast-fonts-"));
  const fetchOnce = (body: Uint8Array | null, status = 200) => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      calls.push(url);
      return new Response(body, { status });
    });
    return calls;
  };

  it("downloads nothing for a PR without CJK text, or when the system draws it", async () => {
    const calls = fetchOnce(bytes);
    expect(await cjkFont(["const a = 1;"], () => {})).toEqual({ paths: [] });
    const drawn = await cjkFont(["用户"], () => {}, { draws: () => true });
    expect(drawn).toEqual({ paths: [] });
    expect(calls).toEqual([]);
  });

  it("downloads the font once, checks it, and then reads it from the cache", async () => {
    const dir = await temp();
    const calls = fetchOnce(bytes);
    const opts = { dir, source, draws: () => false };
    const first = await cjkFont(["用户"], () => {}, opts);
    expect(first).toEqual({ paths: [join(dir, CJK_FONT.file)] });
    const again = await cjkFont(["用户"], () => {}, opts);
    expect(again).toEqual(first);
    expect(calls).toEqual(["https://fonts.test/x.otf"]);
    await rm(dir, { recursive: true, force: true });
  });

  it("refuses a file that is not the pinned one, and keeps going without it", async () => {
    const dir = await temp();
    fetchOnce(new TextEncoder().encode("something else"));
    const res = await cjkFont(["用户"], () => {}, { dir, source, draws: () => false });
    expect(res.paths).toEqual([]);
    expect(res.problem).toMatch(/not the expected one/);
    expect(await readdir(dir)).toEqual([]);
    await rm(dir, { recursive: true, force: true });
  });

  it("tries again when the server fails for a moment", async () => {
    const dir = await temp();
    let calls = 0;
    vi.stubGlobal("fetch", async () =>
      ++calls === 1 ? new Response(null, { status: 503 }) : new Response(bytes),
    );
    const res = await cjkFont(["用户"], () => {}, { dir, source, draws: () => false, retryMs: 1 });
    expect(res).toEqual({ paths: [join(dir, CJK_FONT.file)] });
    expect(calls).toBe(2);
    await rm(dir, { recursive: true, force: true });
  });

  it("explains a failed download", async () => {
    const dir = await temp();
    const calls = fetchOnce(null, 404);
    const res = await cjkFont(["로그인"], () => {}, {
      dir,
      source,
      draws: () => false,
      retryMs: 1,
    });
    expect(res).toEqual({
      paths: [],
      problem: "the font for Chinese, Japanese and Korean failed to download: HTTP 404",
    });
    expect(calls).toHaveLength(1);
    await rm(dir, { recursive: true, force: true });
  });

  it("pins an exact commit of Google's Noto CJK repository", () => {
    expect(CJK_FONT.url).toMatch(
      /^https:\/\/raw\.githubusercontent\.com\/notofonts\/noto-cjk\/[0-9a-f]{40}\/Sans\/Mono\//,
    );
    expect(CJK_FONT.blob).toMatch(/^[0-9a-f]{40}$/);
  });
});

describe("videoTexts", () => {
  it("covers the script, the PR's names and the code on screen", () => {
    const ctx = { ...sampleContext(), title: "登录限制" };
    const shown = formatContext(ctx);
    const texts = videoTexts(sampleScript(), ctx, shown).join("\n");
    expect(texts).toContain("登录限制");
    expect(texts).toContain(ctx.files[0]?.path ?? "missing");
    const row = [...shown.shown.values()][0]?.rows[0]?.text ?? "missing";
    expect(texts).toContain(row);
    expect(texts).toContain(sampleScript().scenes[0]?.title ?? "missing");
  });
});
