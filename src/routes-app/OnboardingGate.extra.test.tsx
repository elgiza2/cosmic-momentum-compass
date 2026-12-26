import { describe, expect, it } from "vitest";
import { needsPostSignupOnboarding } from "./OnboardingGate";

const now = Date.parse("2026-12-26T00:00:00Z");
describe("post-signup slide: new accounts only", () => {
  it("new incomplete account sees it", () => {
    expect(needsPostSignupOnboarding({ onboardingCompleted: false, accountCreatedAt: "2026-12-26T00:00:00Z", botCount: 0, now })).toBe(true);
  });
  it("old account never sees it", () => {
    expect(needsPostSignupOnboarding({ onboardingCompleted: false, accountCreatedAt: "2026-01-01T00:00:00Z", botCount: 0, now })).toBe(false);
    expect(needsPostSignupOnboarding({ onboardingCompleted: false, accountCreatedAt: "2026-12-26T00:00:00Z", botCount: 2, now })).toBe(false);
  });
  it("completed account never sees it", () => {
    expect(needsPostSignupOnboarding({ onboardingCompleted: true, accountCreatedAt: "2026-12-26T00:00:00Z", botCount: 0, now })).toBe(false);
  });
});
