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
    [0, false, "request_error"],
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
