import { describe, expect, it, vi } from "vitest";
import {
  canMutateOwnMessage, clampWindowStart, createFrameCoalescer, createTapGuard,
  expandWindowStart, fetchWithTimeout, initialWindowStart, isBlueAccent,
  reconnectDelayMs, shouldShowAuthor, shouldWarnUsage, withTimeout,
} from "./chatStability";

describe("withTimeout / fetchWithTimeout", () => {
  it("rejects a hung promise instead of waiting silently", async () => {
    vi.useFakeTimers();
    const p = withTimeout(new Promise(() => {}), 5000, "timed out");
    const assertion = expect(p).rejects.toThrow("timed out");
    await vi.advanceTimersByTimeAsync(5000);
    await assertion;
    vi.useRealTimers();
  });
  it("passes through a fast result", async () => {
    await expect(withTimeout(Promise.resolve(7), 5000, "x")).resolves.toBe(7);
  });
  it("aborts a hung fetch at the deadline", async () => {
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => new Promise((_res, rej) => {
      init.signal?.addEventListener("abort", () => rej(init.signal?.reason));
    }));
    await expect(fetchWithTimeout("/api/x", { timeoutMs: 20 })).rejects.toThrow(/timed out/);
    vi.unstubAllGlobals();
  });
});

describe("createTapGuard (double-click)", () => {
  it("drops the second tap inside the window, allows a later one", () => {
    const g = createTapGuard(700);
    expect(g.claim("send", 1000)).toBe(true);
    expect(g.claim("send", 1100)).toBe(false);
    expect(g.claim("send", 1800)).toBe(true);
    expect(g.claim("call", 1800)).toBe(true);
  });
  it("holds an async action until released", () => {
    const g = createTapGuard(0);
    const release = g.claimAsync("stop", 1000);
    expect(release).not.toBeNull();
    expect(g.claimAsync("stop", 5000)).toBeNull();
    release?.();
    expect(g.claimAsync("stop", 6000)).not.toBeNull();
  });
});

describe("createFrameCoalescer", () => {
  it("batches a burst of stream events into one flush", async () => {
    const flushes: number[][] = [];
    const c = createFrameCoalescer<number>((items) => flushes.push(items));
    for (let i = 0; i < 50; i++) c.push(i);
    expect(flushes).toHaveLength(0);
    c.flushNow();
    expect(flushes).toHaveLength(1);
    expect(flushes[0]).toHaveLength(50);
    c.dispose();
  });
});

describe("chat render window (150 messages)", () => {
  it("mounts only the newest window and expands backwards", () => {
    expect(initialWindowStart(150)).toBe(90);
    expect(expandWindowStart(90)).toBe(30);
    expect(expandWindowStart(30)).toBe(0);
    expect(initialWindowStart(12)).toBe(0);
    expect(clampWindowStart(90, 40)).toBe(0);
    // A 150-message slice renders 60 rows, not 150.
    const bubbles = Array.from({ length: 150 }, (_, i) => i);
    expect(bubbles.slice(initialWindowStart(bubbles.length))).toHaveLength(60);
  });
});

describe("shouldShowAuthor", () => {
  it("never repeats the bot name in a one-bot chat", () => {
    expect(shouldShowAuthor({ isGroup: false, speakerId: "a", prevRole: null })).toBe(false);
    expect(shouldShowAuthor({ isGroup: false, speakerId: "a", prevRole: "user" })).toBe(false);
  });
  it("shows it in groups only when the speaker changes", () => {
    expect(shouldShowAuthor({ isGroup: true, speakerId: "a", prevRole: "user" })).toBe(true);
    expect(shouldShowAuthor({ isGroup: true, speakerId: "a", prevRole: "agent", prevSpeakerId: "a" })).toBe(false);
    expect(shouldShowAuthor({ isGroup: true, speakerId: "b", prevRole: "agent", prevSpeakerId: "a" })).toBe(true);
  });
});

describe("usage warning + mutation rights + misc", () => {
  it("warns quietly at 80% from real data only", () => {
    expect(shouldWarnUsage(79)).toBe(false);
    expect(shouldWarnUsage(80)).toBe(true);
    expect(shouldWarnUsage(99)).toBe(true);
    expect(shouldWarnUsage(100)).toBe(false);
    expect(shouldWarnUsage(null)).toBe(false);
    expect(shouldWarnUsage(undefined)).toBe(false);
  });
  it("only own live user messages can be edited/deleted", () => {
    expect(canMutateOwnMessage({ role: "user", messageId: "m1" })).toBe(true);
    expect(canMutateOwnMessage({ role: "agent", messageId: "m1" })).toBe(false);
    expect(canMutateOwnMessage({ role: "user", messageId: "m1", deleted: true })).toBe(false);
    expect(canMutateOwnMessage({ role: "user", messageId: "m1", failed: true })).toBe(false);
    expect(canMutateOwnMessage({ role: "user", messageId: null })).toBe(false);
  });
  it("reconnect backoff is capped", () => {
    expect(reconnectDelayMs(0)).toBe(1000);
    expect(reconnectDelayMs(3)).toBe(8000);
    expect(reconnectDelayMs(30)).toBe(15000);
  });
  it("recognizes saved blue accents", () => {
    expect(isBlueAccent("telegram")).toBe(true);
    expect(isBlueAccent("#2aabee")).toBe(true);
    expect(isBlueAccent("#ec4899")).toBe(false);
    expect(isBlueAccent("emerald")).toBe(false);
    expect(isBlueAccent(null)).toBe(false);
  });
});
