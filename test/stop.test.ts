import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { onStop } from "../src/action/stop.ts";

function fakeProcess() {
  const events = new EventEmitter();
  const exited = new Promise<number>((ok) => {
    Object.assign(events, { exit: (code: number) => ok(code) });
  });
  return { proc: events as unknown as NodeJS.Process, exited };
}

describe("onStop", () => {
  it("says the run stopped, then exits with an error, on SIGINT", async () => {
    const { proc, exited } = fakeProcess();
    const status = vi.fn(async () => {});
    onStop({ status }, () => true, proc);
    proc.emit("SIGINT", "SIGINT");
    expect(await exited).toBe(1);
    expect(status).toHaveBeenCalledWith(expect.stringMatching(/^Stopped before the video/));
  });

  it("writes nothing before the comments were read, so there is never a second comment", async () => {
    const { proc, exited } = fakeProcess();
    const status = vi.fn(async () => {});
    onStop({ status }, () => false, proc);
    proc.emit("SIGTERM", "SIGTERM");
    expect(await exited).toBe(1);
    expect(status).not.toHaveBeenCalled();
  });

  it("still exits when GitHub does not answer", async () => {
    const { proc, exited } = fakeProcess();
    onStop({ status: () => Promise.reject(new Error("502")) }, () => true, proc);
    proc.emit("SIGINT", "SIGINT");
    expect(await exited).toBe(1);
  });
});
