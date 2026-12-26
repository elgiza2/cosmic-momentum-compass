import { describe, expect, it } from "vitest";
import {
  dailyTokenLimitForPlan,
  PLAN_DAILY_TOKEN_LIMITS,
  PLAN_PRICES,
  playGiftProductId,
  playProductId,
  priceOf,
  introLadderPriceUsd,
  introStepDiscountPercent,
} from "./plans";

describe("PLAN_PRICES", () => {
  it.each([
    ["plus", "monthly", 20],
    ["plus", "yearly", 199],
    ["pro", "monthly", 60],
    ["pro", "yearly", 599],
    ["ultra", "monthly", 120],
    ["ultra", "yearly", 999],
  ])("priceOf(%s, %s) = $%s", (tier, interval, expected) => {
    expect(priceOf(tier as string, interval as string)).toBe(expected);
    expect(PLAN_PRICES[tier as keyof typeof PLAN_PRICES][interval as "monthly" | "yearly"]).toBe(expected);
  });

  it.each([
    ["free", "monthly"],
    ["plus", "weekly"],
    ["pro", "daily"],
    ["unknown", "monthly"],
    ["", "monthly"],
    ["plus", ""],
    ["PLUS", "monthly"],
    ["Plus", "Monthly"],
  ])("priceOf(%s, %s) = null (not sold)", (tier, interval) => {
    expect(priceOf(tier as string, interval as string)).toBeNull();
  });

  it("yearly is cheaper per month than monthly for every tier", () => {
    (["plus", "pro", "ultra"] as const).forEach((tier) => {
      const monthly = PLAN_PRICES[tier].monthly!;
      const yearly = PLAN_PRICES[tier].yearly!;
      expect(yearly).toBeLessThan(monthly * 12);
      expect(yearly / 12).toBeLessThan(monthly);
    });
  });

  it("has exactly the three paid tiers", () => {
    expect(Object.keys(PLAN_PRICES).sort()).toEqual(["plus", "pro", "ultra"]);
  });
});

describe("PLAN_DAILY_TOKEN_LIMITS", () => {
  it.each([
    ["free", 500_000],
    ["plus", 250_000], // raw tier number; effective cap is floored at free below
    ["pro", 500_000],
    ["ultra", 1_000_000],
  ])("%s allows %s tokens/day", (plan, expected) => {
    expect(PLAN_DAILY_TOKEN_LIMITS[plan as keyof typeof PLAN_DAILY_TOKEN_LIMITS]).toBe(expected);
  });
});

describe("dailyTokenLimitForPlan", () => {
  it.each([
    ["free", 500_000],
    ["Free", 500_000],
    ["FREE", 500_000],
    ["plus", 500_000],
    ["Plus", 500_000],
    ["PLUS", 500_000],
    ["pro", 500_000],
    ["Pro", 500_000],
    ["ultra", 1_000_000],
    ["Ultra", 1_000_000],
    [null, 500_000],
    [undefined, 500_000],
    ["", 500_000],
    ["unknown", 500_000],
    ["trial", 500_000],
    ["plus ", 500_000], // trimmed: a subscribed row must not fall to the free cap
    [" plus", 500_000],
    ["pro-plus", 500_000], // legacy spelling resolves to its paid tier, never free
  ])("dailyTokenLimitForPlan(%s) = %s", (plan, expected) => {
    expect(dailyTokenLimitForPlan(plan as string | null | undefined)).toBe(expected);
  });
});

describe("playProductId / playGiftProductId", () => {
  it.each([
    ["plus", "monthly", "ceyo_plus_monthly"],
    ["plus", "yearly", "ceyo_plus_yearly"],
    ["pro", "monthly", "ceyo_pro_monthly"],
    ["pro", "yearly", "ceyo_pro_yearly"],
    ["ultra", "monthly", "ceyo_ultra_monthly"],
    ["ultra", "yearly", "ceyo_ultra_yearly"],
  ])("playProductId(%s, %s) = %s", (tier, interval, expected) => {
    expect(playProductId(tier as "plus" | "pro" | "ultra", interval as "monthly" | "yearly")).toBe(expected);
  });
  it.each([
    ["plus", "monthly", "ceyo_gift_plus_monthly"],
    ["plus", "yearly", "ceyo_gift_plus_yearly"],
    ["pro", "monthly", "ceyo_gift_pro_monthly"],
    ["pro", "yearly", "ceyo_gift_pro_yearly"],
    ["ultra", "monthly", "ceyo_gift_ultra_monthly"],
    ["ultra", "yearly", "ceyo_gift_ultra_yearly"],
  ])("playGiftProductId(%s, %s) = %s", (tier, interval, expected) => {
    expect(playGiftProductId(tier as "plus" | "pro" | "ultra", interval as "monthly" | "yearly")).toBe(expected);
  });
  it("gift ids differ from subscription ids for the same plan", () => {
    expect(playGiftProductId("pro", "monthly")).not.toBe(playProductId("pro", "monthly"));
  });
});

describe("per-tier intro ladder", () => {
  it.each([
    ["plus", 20, 1, 1], ["plus", 20, 2, 2], ["plus", 20, 3, 6], ["plus", 20, null, 20],
    ["pro", 60, 1, 5], ["pro", 60, 2, 10], ["pro", 60, 3, 18], ["pro", 60, null, 60],
    ["ultra", 120, 1, 10], ["ultra", 120, 2, 20], ["ultra", 120, 3, 36], ["ultra", 120, null, 120],
  ])("introLadderPriceUsd(%s, %s, %s) = %s", (tier, full, step, expected) => {
    expect(introLadderPriceUsd(tier as string, full as number, step as number | null)).toBe(expected);
  });
  it.each([["plus", 20, 1, 95], ["pro", 60, 1, 92], ["ultra", 120, 1, 92], ["plus", 1, 1, 0]])(
    "introStepDiscountPercent(%s, %s, %s) = %s", (tier, full, step, expected) => {
      expect(introStepDiscountPercent(tier as string, full as number, step as number)).toBe(expected);
    });
  it.each([-1, 0, NaN, Infinity])("introLadderPriceUsd(plus, %s, 1) throws", (full) => {
    expect(() => introLadderPriceUsd("plus", full as number, 1)).toThrow("Invalid subscription promotion");
  });
});
