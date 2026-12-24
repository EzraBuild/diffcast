import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createCanvas, loadImage, type SKRSContext2D } from "@napi-rs/canvas";
import type { Octokit } from "@octokit/rest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { formatContext } from "../src/context/format.ts";
import type { FileChange } from "../src/context/types.ts";
import { Browser, chromePath } from "../src/preview/browser.ts";
import { capturePreview, rejectShot } from "../src/preview/capture.ts";
import { visibleChange } from "../src/preview/compare.ts";
import { changedRoute, findPreview, routeOf } from "../src/preview/find.ts";
import { createFilm } from "../src/render/film.ts";
import { withPreview } from "../src/render/story.ts";
import { VIDEO } from "../src/render/theme.ts";
import { buildTimeline, estimateSpeech } from "../src/render/timeline.ts";
import { sampleContext, sampleScript } from "./fixtures/sample.ts";

describe("routeOf", () => {
  it.each([
    ["app/page.tsx", "/"],
    ["web/app/(marketing)/pricing/page.tsx", "/pricing"],
    ["src/app/docs/intro/page.mdx", "/docs/intro"],
    ["pages/index.js", "/"],
    ["src/pages/about.astro", "/about"],
    ["pages/blog/index.tsx", "/blog"],
    ["src/routes/settings/+page.svelte", "/settings"],
  ])("%s is %s", (file, route) => {
    expect(routeOf(file)).toBe(route);
  });
  it.each([
    "app/blog/[slug]/page.tsx",
    "pages/api/login.ts",
    "pages/_app.tsx",
    "src/lib/page.ts",
    "app/components/homepage.tsx",
    "app/components/landing-page.tsx",
    "app/_components/page.tsx",
    "src/routes/widgets/My+page.svelte",
  ])("%s has no fixed address", (file) => {
    expect(routeOf(file)).toBeUndefined();
  });

  it("keeps pages whose names only start like api", () => {
    expect(routeOf("app/api-docs/page.tsx")).toBe("/api-docs");
    expect(routeOf("pages/apiary.tsx")).toBe("/apiary");
  });

  it.each([
    String.raw`pages/\internal.corp:8443/admin.tsx`,
    "pages//evil.example/admin.tsx",
    "app/@evil.example/x/page.tsx",
    "pages/%2F%2Fevil.example.tsx",
    "pages/..%2F..%2Fx.tsx",
  ])("never leaves the deployment for %s", (file) => {
    const route = routeOf(file);
    if (route === undefined) return;
    expect(new URL(route, "https://pr-7.vercel.app").origin).toBe("https://pr-7.vercel.app");
  });
});

describe("changedRoute picks real pages", () => {
  it("prefers a real page over a component named like one", () => {
    const f = (path: string, additions: number): FileChange => ({
      path,
      status: "modified",
      additions,
      deletions: 0,
      language: "tsx",
      kind: "source",
      hunks: [],
    });
    const files = [f("app/components/homepage.tsx", 90), f("app/pricing/page.tsx", 5)];
    expect(changedRoute(files)).toBe("/pricing");
  });
});

describe("changedRoute", () => {
  const f = (path: string, over: Partial<FileChange> = {}): FileChange => ({
    path,
    status: "modified",
    additions: 1,
    deletions: 0,
    language: "tsx",
    kind: "source",
    hunks: [],
    ...over,
  });
  it("is the page whose own file changed most", () => {
    const files = [f("app/page.tsx"), f("app/pricing/page.tsx", { additions: 40 })];
    expect(changedRoute(files)).toBe("/pricing");
    expect(changedRoute([f("lib/a.ts", { additions: 99 }), f("app/page.tsx")])).toBe("/");
  });
  it("does not guess a page for shared components, tests, docs or deleted files", () => {
    expect(changedRoute([f("components/Button.tsx")])).toBeUndefined();
    expect(changedRoute([f("src/server.ts")])).toBeUndefined();
    expect(changedRoute([f("pages/a.tsx", { kind: "test" })])).toBeUndefined();
    expect(changedRoute([f("app/old/page.tsx", { status: "removed" })])).toBeUndefined();
  });
});

describe("findPreview", () => {
  /** Deployments by commit or environment name, as [url, environment]. */
  const fake = (deployments: Record<string, [string, string]>, statuses: unknown[] = []) =>
    ({
      repos: {
        listDeployments: async (q: { sha?: string; environment?: string }) => {
          const hit = deployments[q.sha ?? q.environment ?? ""];
          return { data: hit ? [{ id: hit[0], environment: hit[1] }] : [] };
        },
        listDeploymentStatuses: async ({ deployment_id }: { deployment_id: string }) => ({
          data: [{ state: "pending" }, { state: "success", environment_url: deployment_id }],
        }),
        getCombinedStatusForRef: async () => ({ data: { statuses } }),
      },
    }) as unknown as Octokit;

  it("pairs a Vercel preview with production", async () => {
    const gh = fake({
      abc: ["https://pr.vercel.app", "Preview"],
      Production: ["https://acme.com", "Production"],
    });
    expect(await findPreview(gh, "o", "r", "abc")).toEqual({
      after: "https://pr.vercel.app",
      before: "https://acme.com",
    });
  });

  it("never compares two different sites of one repo", async () => {
    const sites: Record<string, [string, string]> = {
      abc: ["https://web-pr.vercel.app", "Preview – web"],
      Production: ["https://docs.acme.com", "Production"],
    };
    expect(await findPreview(fake(sites), "o", "r", "abc")).toEqual({
      after: "https://web-pr.vercel.app",
    });
    sites["Production – web"] = ["https://acme.com", "Production – web"];
    expect((await findPreview(fake(sites), "o", "r", "abc"))?.before).toBe("https://acme.com");
  });

  it("works out Netlify's live site from the preview address", async () => {
    const status = (target_url: string) => [
      { context: "netlify/x/deploy-preview", state: "success", target_url },
    ];
    const good = fake({}, status("https://deploy-preview-45--my-site.netlify.app/"));
    expect(await findPreview(good, "o", "r", "abc")).toEqual({
      after: "https://deploy-preview-45--my-site.netlify.app",
      before: "https://my-site.netlify.app",
    });
    for (const url of ["https://evil.example/netlify.app", "https://app.netlify.com/sites/x"])
      expect(await findPreview(fake({}, status(url)), "o", "r", "abc")).toBeUndefined();
  });

  it("returns nothing without a deployment", async () => {
    expect(await findPreview(fake({}), "o", "r", "abc")).toBeUndefined();
  });
});

describe("visibleChange", () => {
  const page = (draw?: (c: SKRSContext2D) => void, height = 1000) => {
    const canvas = createCanvas(1440, height);
    const c = canvas.getContext("2d");
    c.fillStyle = "#101010";
    c.fillRect(0, 0, 1440, height);
    draw?.(c);
    return canvas.toBuffer("image/png");
  };
  it("sees a new word but not faint noise", async () => {
    const word = page((c) => {
      c.fillStyle = "#fff";
      c.font = '20px "Geist"';
      c.fillText("New feature", 200, 300);
    });
    const noise = page((c) => {
      c.fillStyle = "#161616";
      c.fillRect(0, 0, 1440, 500);
    });
    expect(await visibleChange(page(), word)).toBeGreaterThan(0.0001);
    expect(await visibleChange(page(), noise)).toBe(0);
    expect(await visibleChange(page(), page())).toBe(0);
  });
  it("counts a longer page as changed", async () => {
    expect(await visibleChange(page(), page(undefined, 2000))).toBeCloseTo(0.5, 1);
  });
});

describe("rejectShot", () => {
  const ok = { url: "https://a.app/x", status: 200, title: "Pricing" };
  it("refuses errors and login pages", () => {
    const asked = "https://a.app/x";
    expect(rejectShot(ok, asked)).toBeUndefined();
    expect(rejectShot({ ...ok, status: 404 }, asked)).toContain("404");
    expect(rejectShot({ ...ok, url: "https://vercel.com/login" }, asked)).toContain("login");
    expect(rejectShot({ ...ok, title: "Log in - Acme" }, asked)).toContain("log in");
  });
});

describe.skipIf(!chromePath())("Browser", () => {
  let server: Server;
  let base = "";
  let leaked = "";
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === "/missing") {
        res.writeHead(404).end("<title>Nope</title>");
        return;
      }
      if (req.url === "/busy") {
        // Loads, then keeps the page's only thread busy for good.
        res.writeHead(200, { "content-type": "text/html" });
        res.end("<title>Busy</title><script>onload=()=>setTimeout(()=>{for(;;);},300)</script>");
        return;
      }
      leaked += JSON.stringify(req.headers);
      res.writeHead(200, { "content-type": "text/html" });
      res.end(
        `<title>Hi</title><body style="margin:0;background:#00f"><div style="height:1800px"></div><script>setTimeout(()=>document.body.style.background="#0f0",200)</script>`,
      );
    }).listen(0, "127.0.0.1");
    await new Promise((ok) => server.once("listening", ok));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server.close());

  it("captures a settled page at full height, and reports status", async () => {
    const browser = await Browser.launch();
    try {
      const shot = await browser.capture(`${base}/`, { width: 800, height: 600, maxHeight: 2600 });
      const img = await loadImage(shot.png);
      expect([img.width, img.height]).toEqual([800, 1800]);
      const c = createCanvas(800, 1800).getContext("2d");
      c.drawImage(img, 0, 0);
      // Green, not blue: it waited for the script to finish.
      expect([...c.getImageData(10, 1700, 1, 1).data]).toEqual([0, 255, 0, 255]);
      expect(shot).toMatchObject({ status: 200, title: "Hi" });
      const size = { width: 800, height: 600, maxHeight: 600 };
      expect((await browser.capture(`${base}/missing`, size)).status).toBe(404);
      await expect(browser.capture("http://127.0.0.1:1/", size)).rejects.toThrow(/did not load/);
    } finally {
      await browser.close();
    }
    expect(leaked).not.toContain("DIFFCAST");
  }, 60_000);

  it("gives up on a page that never answers, and on a closed browser", async () => {
    const browser = await Browser.launch({ callTimeoutMs: 3000 });
    const size = { width: 800, height: 600, maxHeight: 600 };
    try {
      const t0 = Date.now();
      await expect(browser.capture(`${base}/busy`, size)).rejects.toThrow(/did not answer/);
      expect(Date.now() - t0).toBeLessThan(20_000);
    } finally {
      await browser.close();
    }
    await expect(browser.capture(`${base}/`, size)).rejects.toThrow(/closed the connection/);
  }, 60_000);
});

describe("capturePreview", () => {
  it("goes ahead without the page when finding it takes too long", async () => {
    const stuck = {
      repos: { listDeployments: () => new Promise(() => {}) },
    } as unknown as Octokit;
    const ctx = sampleContext();
    const page = ctx.files[0] as FileChange;
    ctx.files = [{ ...page, path: "app/pricing/page.tsx", status: "modified", kind: "source" }];
    const log: string[] = [];
    const t0 = Date.now();
    expect(await capturePreview(stuck, ctx, (l) => log.push(l), 200)).toBeUndefined();
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(log.join()).toContain("gave up after 0.2 seconds");
  });
});

describe("ui scene", () => {
  const png = (color: string, h: number) => {
    const c = createCanvas(1440, h);
    const x = c.getContext("2d");
    x.fillStyle = color;
    x.fillRect(0, 0, 1440, h);
    return c.toBuffer("image/png");
  };
  it("goes after the code, and draws both screenshots", async () => {
    const shots = { route: "/pricing", before: png("#336699", 1000), after: png("#aa3344", 2600) };
    const story = withPreview(sampleScript(), shots);
    expect(story.scenes.map((s) => s.type)).toEqual([
      "intro",
      "overview",
      "code",
      "code",
      "ui",
      "diagram",
      "risks",
      "test",
    ]);
    const ctx = sampleContext();
    const timeline = buildTimeline(story, estimateSpeech(story));
    const film = await createFilm({ timeline, ctx, shown: formatContext(ctx), preview: shots });
    const canvas = createCanvas(VIDEO.width, VIDEO.height);
    const c = canvas.getContext("2d");
    const ui = timeline.scenes[4];
    film.draw(c, (ui?.start ?? 0) + 1.5);
    expect([...c.getImageData(500, 600, 1, 1).data]).toEqual([0x33, 0x66, 0x99, 255]);
    expect([...c.getImageData(1400, 600, 1, 1).data]).toEqual([0xaa, 0x33, 0x44, 255]);
  });
  it("changes nothing when there is no preview", () => {
    const script = sampleScript();
    expect(withPreview(script, undefined)).toBe(script);
  });
});
