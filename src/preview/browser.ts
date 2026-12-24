import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const CANDIDATES = [
  process.env.DIFFCAST_CHROME,
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
];

export const chromePath = () => CANDIDATES.find((p) => p && existsSync(p));

export interface Shot {
  png: Buffer;
  /** Where the page ended up after redirects. */
  url: string;
  title: string;
  status: number;
}

/** No DevTools call takes this long unless the page is stuck. */
const CALL_TIMEOUT_MS = 20_000;

type Reply = {
  id?: number;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { message: string };
};

/** A headless Chrome driven over the DevTools protocol, with a throwaway profile. */
export class Browser {
  private readonly proc: ChildProcess;
  private readonly profile: string;
  private readonly ws: WebSocket;
  private readonly waiting = new Map<
    number,
    { ok: (v: unknown) => void; no: (e: Error) => void }
  >();
  private readonly listeners = new Set<(m: Reply) => void>();
  private readonly callTimeout: number;
  private seq = 0;

  private constructor(proc: ChildProcess, profile: string, ws: WebSocket, callTimeout: number) {
    this.proc = proc;
    this.profile = profile;
    this.ws = ws;
    this.callTimeout = callTimeout;
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(String(e.data)) as Reply;
      const w = m.id === undefined ? undefined : this.waiting.get(m.id);
      if (w && m.id !== undefined) {
        this.waiting.delete(m.id);
        if (m.error) w.no(new Error(m.error.message));
        else w.ok(m.result);
      } else for (const l of this.listeners) l(m);
    });
    ws.addEventListener("close", () => {
      for (const w of this.waiting.values()) w.no(new Error("Chrome closed the connection"));
      this.waiting.clear();
    });
  }

  static async launch(o: { callTimeoutMs?: number } = {}): Promise<Browser> {
    const path = chromePath();
    if (!path) throw new Error("Chrome was not found. Set DIFFCAST_CHROME.");
    const profile = await mkdtemp(join(tmpdir(), "diffcast-chrome-"));
    const args = ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`];
    args.push("--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--mute-audio");
    args.push("--force-color-profile=srgb", "--disable-extensions", "about:blank");
    // The page under test gets none of our secrets, not even through Chrome's environment.
    const env = { PATH: process.env.PATH, HOME: profile, SYSTEMROOT: process.env.SYSTEMROOT };
    const proc = spawn(path, args, { stdio: "ignore", env });
    let failed: Error | undefined;
    proc.on("error", (e) => {
      failed = e;
    });
    const portFile = join(profile, "DevToolsActivePort");
    // A busy runner can take over 10 seconds to start Chrome (seen on GitHub's runners).
    for (let i = 0; i < 300; i++) {
      if (failed) throw failed;
      if (proc.exitCode !== null) throw new Error(`Chrome stopped (exit ${proc.exitCode})`);
      const port = existsSync(portFile) ? (await readFile(portFile, "utf8")).split("\n")[0] : "";
      if (port) {
        const res = await fetch(`http://127.0.0.1:${port}/json`).catch(() => undefined);
        const pages = (await res?.json().catch(() => [])) as
          | Array<{ type: string; webSocketDebuggerUrl: string }>
          | undefined;
        const page = pages?.find((p) => p.type === "page");
        if (page) {
          const ws = new WebSocket(page.webSocketDebuggerUrl);
          await new Promise<void>((ok, no) => {
            ws.addEventListener("open", () => ok());
            ws.addEventListener("error", () => no(new Error("Could not connect to Chrome")));
          });
          return new Browser(proc, profile, ws, o.callTimeoutMs ?? CALL_TIMEOUT_MS);
        }
      }
      await sleep(100);
    }
    proc.kill();
    throw new Error("Chrome did not start within 30 seconds");
  }

  private send<T>(method: string, params: object = {}): Promise<T> {
    // A message on a closed socket is dropped without an error, and would wait forever.
    if (this.ws.readyState !== WebSocket.OPEN)
      return Promise.reject(new Error("Chrome closed the connection"));
    const id = ++this.seq;
    return new Promise<T>((ok, no) => {
      // A page stuck in a loop never answers Runtime.evaluate.
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        no(new Error(`Chrome did not answer ${method} within ${this.callTimeout / 1000} seconds`));
      }, this.callTimeout);
      const done =
        <A>(f: (a: A) => void) =>
        (a: A) => {
          clearTimeout(timer);
          f(a);
        };
      this.waiting.set(id, { ok: done(ok as (v: unknown) => void), no: done(no) });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  /** Opens a page, waits for it to settle, and captures up to `maxHeight` of it. */
  async capture(
    url: string,
    o: { width: number; height: number; maxHeight: number },
  ): Promise<Shot> {
    let status = 0;
    let busy = 0;
    let loaded = false;
    const watch = (m: Reply) => {
      const p = m.params as { type?: string; response?: { status: number } } | undefined;
      if (m.method === "Network.responseReceived" && p?.type === "Document" && !status)
        status = p.response?.status ?? 0;
      if (m.method === "Network.requestWillBeSent") busy++;
      if (m.method === "Network.loadingFinished" || m.method === "Network.loadingFailed") busy--;
      if (m.method === "Page.loadEventFired") loaded = true;
    };
    this.listeners.add(watch);
    try {
      await this.send("Page.enable");
      await this.send("Network.enable");
      const size = { width: o.width, height: o.height, deviceScaleFactor: 1, mobile: false };
      await this.send("Emulation.setDeviceMetricsOverride", size);
      // Animations jump to their end state, so both shots show finished pages.
      const features = [{ name: "prefers-reduced-motion", value: "reduce" }];
      await this.send("Emulation.setEmulatedMedia", { features });
      const nav = await this.send<{ errorText?: string }>("Page.navigate", { url });
      if (nav.errorText) throw new Error(`${url} did not load: ${nav.errorText}`);
      let calm = 0;
      for (let i = 0; i < 100 && calm < 5; i++) {
        await sleep(150);
        calm = loaded && busy <= 0 ? calm + 1 : 0;
      }
      if (!loaded) throw new Error(`${url} did not finish loading in 15 seconds`);
      const info = await this.send<{ result: { value: string } }>("Runtime.evaluate", {
        returnByValue: true,
        expression:
          "JSON.stringify({url:location.href,title:document.title,h:document.documentElement.scrollHeight})",
      });
      const page = JSON.parse(info.result.value) as { url: string; title: string; h: number };
      const height = Math.max(o.height, Math.min(o.maxHeight, page.h));
      const { data } = await this.send<{ data: string }>("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: o.width, height, scale: 1 },
      });
      return { png: Buffer.from(data, "base64"), url: page.url, title: page.title, status };
    } finally {
      this.listeners.delete(watch);
    }
  }

  async close(): Promise<void> {
    const gone = new Promise<void>((ok) => {
      if (this.proc.exitCode !== null) ok();
      else this.proc.once("exit", () => ok());
    });
    this.send("Browser.close").catch(() => {});
    await Promise.race([gone, sleep(3000)]);
    if (this.proc.exitCode === null) this.proc.kill();
    this.ws.close();
    await rm(this.profile, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
  }
}
