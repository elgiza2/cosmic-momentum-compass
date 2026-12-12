import { describe, expect, it } from "vitest";
import { canUseAuthorizedBackup, classifyProviderFailure, type ProviderFailure } from "./providerFailover";

describe("classifyProviderFailure", () => {
  it.each([
    [401, false, "invalid_key"],
    [401, true, "invalid_key"],
    [402, false, "exhausted"],
    [402, true, "exhausted"],
    [200, true, "exhausted"],
    [500, true, "exhausted"],
    [429, false, "rate_limit"],
    [429, true, "exhausted"],
    [500, false, "temporary"],
    [502, false, "temporary"],
    [503, false, "temporary"],
    [599, false, "temporary"],
    [400, false, "request_error"],
    [403, false, "invalid_key"],
    [404, false, "request_error"],
    [200, false, "request_error"],
    [301, false, "request_error"],
    [0, false, "temporary"], // network failure: no HTTP status
  ])("status %d exhausted=%s -> %s", (status, exhausted, expected) => {
    expect(classifyProviderFailure(status, exhausted)).toBe(expected);
  });
  it("defaults exhausted to false", () => {
    expect(classifyProviderFailure(402)).toBe("exhausted");
    expect(classifyProviderFailure(200)).toBe("request_error");
  });
});

describe("canUseAuthorizedBackup", () => {
  it.each([
    ["invalid_key", true, true],
    ["exhausted", true, true],
    ["temporary", true, true],
    ["rate_limit", true, false],
    ["request_error", true, false],
    ["invalid_key", false, false],
    ["exhausted", false, false],
    ["temporary", false, false],
    ["rate_limit", false, false],
    ["request_error", false, false],
  ])("%s with provider backup %s -> %s", (failure, allowed, expected) => {
    expect(canUseAuthorizedBackup(failure as ProviderFailure, allowed)).toBe(expected);
  });
  it("never substitutes a key to bypass a rate limit", () => {
    expect(canUseAuthorizedBackup("rate_limit", true)).toBe(false);
  });
});

import {
  AllProvidersDownError,
  allProvidersDownMessage,
  cooldownMsForStatus,
  distributeCandidates,
  healthBucket,
  isAllProvidersDown,
  retryBackoffMs,
} from "./providerFailover";

describe("circuit breaker cooldowns", () => {
  const centre = () => 0.5; // jitter factor exactly 1
  it("402/401/403 open long and escalate per strike, capped at 6h", () => {
    expect(cooldownMsForStatus(402, 1, undefined, centre)).toBe(30 * 60_000);
    expect(cooldownMsForStatus(401, 2, undefined, centre)).toBe(60 * 60_000);
    expect(cooldownMsForStatus(403, 3, undefined, centre)).toBe(120 * 60_000);
    expect(cooldownMsForStatus(402, 20, undefined, centre)).toBe(6 * 60 * 60_000);
  });
  it("429 is medium, 5xx/network short, request errors never cool", () => {
    expect(cooldownMsForStatus(429, 1, undefined, centre)).toBe(5 * 60_000);
    expect(cooldownMsForStatus(503, 1, undefined, centre)).toBe(30_000);
    expect(cooldownMsForStatus(0, 2, undefined, centre)).toBe(60_000);
    expect(cooldownMsForStatus(400, 5, undefined, centre)).toBe(0);
    expect(cooldownMsForStatus(404, 5, undefined, centre)).toBe(0);
  });
  it("honours Retry-After inside bounds and never shortens billing cooldown", () => {
    expect(cooldownMsForStatus(429, 1, 45, centre)).toBe(45_000);
    expect(cooldownMsForStatus(429, 1, 86_400, centre)).toBe(60 * 60_000);
    expect(cooldownMsForStatus(402, 1, 10, centre)).toBe(30 * 60_000);
  });
  it("jitter spreads probes within ±20%", () => {
    expect(cooldownMsForStatus(503, 1, undefined, () => 0)).toBe(24_000);
    expect(cooldownMsForStatus(503, 1, undefined, () => 1)).toBe(36_000);
  });
  it("retry backoff is exponential, jittered and bounded", () => {
    expect(retryBackoffMs(0, centre)).toBe(1000);
    expect(retryBackoffMs(3, centre)).toBe(8000);
    expect(retryBackoffMs(30, centre)).toBe(30_000);
    expect(retryBackoffMs(0, () => 0)).toBe(750);
  });
});

describe("health-aware distribution", () => {
  type C = { id: string; group: string; tier: number; failure_count: number; cooldown_until?: string | null; last_used_at?: string | null };
  const now = Date.parse("2026-12-12T12:00:00Z");
  const opts = {
    groupOf: (c: C) => c.group,
    tierOf: (c: C) => c.tier,
    healthOf: (c: C) => c,
    primaryGroup: "meta",
    now,
  };
  const c = (id: string, group: string, tier: number, over: Partial<C> = {}): C =>
    ({ id, group, tier, failure_count: 0, ...over });

  it("healthy Meta leads, then round-robin across provider groups, LRU inside a group", () => {
    const ordered = distributeCandidates([
      c("meta-2", "meta", 0, { last_used_at: "2026-12-12T11:00:00Z" }),
      c("meta-1", "meta", 0, { last_used_at: "2026-12-12T10:00:00Z" }),
      c("co-1", "coarena", 1),
      c("co-2", "coarena", 1),
      c("cb-1", "cerebras", 2),
      c("gem-1", "gemini", 3),
    ], opts);
    expect(ordered.map((x) => x.id)).toEqual(["meta-1", "meta-2", "co-1", "cb-1", "gem-1", "co-2"]);
  });

  it("half-open Meta (402 breaker expired) probes only after healthy fallbacks", () => {
    const ordered = distributeCandidates([
      c("meta-1", "meta", 0, { failure_count: 4, cooldown_until: "2026-12-12T11:00:00Z" }),
      c("gem-1", "gemini", 3),
      c("cb-1", "cerebras", 2),
    ], opts);
    expect(ordered.map((x) => x.id)).toEqual(["cb-1", "gem-1", "meta-1"]);
    expect(healthBucket(ordered[2], now)).toBe(1);
  });

  it("cooling candidates go last, soonest expiry first", () => {
    const ordered = distributeCandidates([
      c("meta-1", "meta", 0, { failure_count: 1, cooldown_until: "2026-12-12T13:00:00Z" }),
      c("gem-1", "gemini", 3, { failure_count: 1, cooldown_until: "2026-12-12T12:05:00Z" }),
      c("cb-1", "cerebras", 2),
    ], opts);
    expect(ordered.map((x) => x.id)).toEqual(["cb-1", "gem-1", "meta-1"]);
  });
});

describe("all providers down", () => {
  it("plain paused update follows the user's language", () => {
    expect(allProvidersDownMessage("اعملي موقع", { continuing: true })).toContain("واقف مؤقتاً");
    expect(allProvidersDownMessage("اعملي موقع", { continuing: true })).toContain("هكمّل لوحدي");
    expect(allProvidersDownMessage("build me a site")).toContain("paused for a moment");
  });
  it("error is retryable and carries providers tried, never keys", () => {
    const e = new AllProvidersDownError({ providersTried: ["meta", "gemini"], lastStatus: 402, retryAfterMs: 60_000 });
    expect(isAllProvidersDown(e)).toBe(true);
    expect(e.retryable).toBe(true);
    expect(e.providersTried).toEqual(["meta", "gemini"]);
    expect(e.userMessage("ازيك")).toContain("واقف مؤقتاً");
    expect(isAllProvidersDown(new Error("boom"))).toBe(false);
  });
});
