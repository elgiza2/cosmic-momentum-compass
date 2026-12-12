import { describe, expect, it, vi } from "vitest";
import { featureFlagsFrom, parseFeatureFlag } from "./featureFlags";
import { percentile, sloBreaches, sloDurationMs } from "./slo";
import { recordSlo } from "./slo.server";
import { debounced, nextPollDelay } from "@/lib/realtimeGuard";

describe("phase7 kill switches", () => {
  it("default ON for missing/blank/unknown values (fail-soft)", () => {
    expect(parseFeatureFlag(undefined)).toBe(true);
    expect(parseFeatureFlag("")).toBe(true);
    expect(parseFeatureFlag("yes")).toBe(true);
    expect(parseFeatureFlag("1")).toBe(true);
    expect(featureFlagsFrom({})).toEqual({ voice: true, background_tasks: true, team_delegation: true, memory_extract: true, cards: true });
  });
  it("only explicit off values disable, per feature", () => {
    for (const off of ["0", "false", "OFF", " no ", "disabled"]) expect(parseFeatureFlag(off)).toBe(false);
    const flags = featureFlagsFrom({ CEYO_FLAG_VOICE: "off", CEYO_FLAG_CARDS: "0" });
    expect(flags.voice).toBe(false);
    expect(flags.cards).toBe(false);
    expect(flags.background_tasks).toBe(true);
    expect(flags.team_delegation).toBe(true);
    expect(flags.memory_extract).toBe(true);
  });
});

describe("phase7 SLO math", () => {
  it("percentile + breach thresholds", () => {
    expect(percentile([], 95)).toBeNull();
    expect(percentile([100, 200, 300, 400, 1000], 95)).toBe(1000);
    const slow = Array.from({ length: 20 }, () => ({ event: "chat_first_reply" as const, durationMs: 25_000, ok: true }));
    expect(sloBreaches(slow)[0].reason).toContain("p95");
    const failing = Array.from({ length: 20 }, (_, i) => ({ event: "call_start" as const, durationMs: 500, ok: i > 4 }));
    expect(sloBreaches(failing)[0].reason).toContain("error rate");
    const healthy = Array.from({ length: 20 }, () => ({ event: "call_start" as const, durationMs: 900, ok: true }));
    expect(sloBreaches(healthy)).toEqual([]);
  });
  it("duration clamps clock skew", () => {
    expect(sloDurationMs(1000, 500)).toBe(0);
    expect(sloDurationMs(0, 10_000_000)).toBe(3_600_000);
  });
});

describe("phase7 controlled failures (simulated)", () => {
  it("DB schema absent / DB down: recordSlo never throws and never blocks", async () => {
    const missingTable = { from: () => ({ insert: async () => ({ error: { message: "relation slo_events does not exist" } }) }) };
    expect(() => recordSlo(missingTable as never, { userId: "u", event: "call_start", startedAtMs: Date.now(), ok: false })).not.toThrow();
    const exploding = { from: () => { throw new Error("network cut"); } };
    expect(() => recordSlo(exploding as never, { event: "send_failed", startedAtMs: Date.now(), ok: false })).not.toThrow();
    const rejecting = { from: () => ({ insert: () => Promise.reject(new Error("429 provider")) }) };
    expect(() => recordSlo(rejecting as never, { event: "chat_first_reply", startedAtMs: Date.now(), ok: false })).not.toThrow();
    await new Promise((r) => setTimeout(r, 10)); // no unhandled rejection escapes
  });
  it("realtime burst coalesces to one refetch; cancel drops it", async () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const call = debounced(fn, 400, 2000);
    for (let i = 0; i < 50; i++) call();
    vi.advanceTimersByTime(399);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    call(); call.cancel();
    vi.advanceTimersByTime(5000);
    expect(fn).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
  it("polling backs off exponentially and caps (stream stall / repeated failure)", () => {
    expect(nextPollDelay(10_000, 0)).toBe(10_000);
    expect(nextPollDelay(10_000, 1)).toBe(20_000);
    expect(nextPollDelay(10_000, 3)).toBe(80_000);
    expect(nextPollDelay(10_000, 99)).toBe(120_000);
    expect(nextPollDelay(10_000, -5)).toBe(10_000);
  });
});
