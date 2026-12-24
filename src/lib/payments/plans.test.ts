import { describe, expect, it } from "vitest";
import { EGYPT_PLAN_PRICES_EGP, FIRST_MONTH_USD, INTRO_LADDER_USD, PLAN_PRICES, discountPercentForPrices, egyptPriceOf, firstMonthDiscountPercent, firstMonthPriceUsd, introLadderPriceUsd, introStepDiscountPercent, introStepUsd, priceOf } from "./plans";

describe("plan prices", () => {
  it("Plus costs $20 monthly", () => expect(priceOf("plus", "monthly")).toBe(20));
  it("Plus costs $199 yearly", () => expect(priceOf("plus", "yearly")).toBe(199));
  it("Pro costs $60 monthly", () => expect(priceOf("pro", "monthly")).toBe(60));
  it("Ultra costs $120 monthly", () => expect(priceOf("ultra", "monthly")).toBe(120));
  it("Pro costs $599 yearly", () => expect(priceOf("pro", "yearly")).toBe(599));
  it("Ultra costs $999 yearly", () => expect(priceOf("ultra", "yearly")).toBe(999));
  it("unknown tiers are rejected", () => expect(priceOf("free", "monthly")).toBeNull());
  it("first paid month is $1 on every monthly tier", () => expect([20,60,120].map(p => firstMonthPriceUsd(p,true))).toEqual([1,1,1]));
  it("FIRST_MONTH_USD is exactly 1", () => expect(FIRST_MONTH_USD).toBe(1));
  it("later months retain the full price", () => expect([20,60,120].map(p => firstMonthPriceUsd(p,false))).toEqual([20,60,120]));
  it("discount percent records 95/98/99 for display only", () => expect([20,60,120].map(firstMonthDiscountPercent)).toEqual([95,98,99]));
  it("invalid prices are rejected", () => expect(() => firstMonthPriceUsd(NaN,true)).toThrow("Invalid subscription promotion"));
  it("intro ladder is $1/$2/$6 then the regular price", () => {
    expect([...INTRO_LADDER_USD]).toEqual([1, 2, 6]);
    expect([1, 2, 3].map(introStepUsd)).toEqual([1, 2, 6]);
    expect([0, null, undefined, 4].map(introStepUsd)).toEqual([null, null, null, null]);
    for (const full of [20, 60, 120]) {
      expect([1, 2, 3, null].map((step) => introLadderPriceUsd(full, step))).toEqual([1, 2, 6, full]);
    }
  });
  it("ladder discount percent is clamped to 0..99 per step", () => {
    expect([1, 2, 3].map((step) => introStepDiscountPercent(20, step))).toEqual([95, 90, 70]);
    expect([1, 2, 3].map((step) => introStepDiscountPercent(60, step))).toEqual([98, 97, 90]);
    expect([1, 2, 3].map((step) => introStepDiscountPercent(120, step))).toEqual([99, 98, 95]);
    expect(introStepDiscountPercent(20, null)).toBe(0);
    expect(introStepDiscountPercent(6, 3)).toBe(0);
  });
  it("badge percent comes from the displayed pair, not the USD ladder", () => {
    // Egypt Plus step 1: ~EGP 54 charged vs fixed EGP 350 regular = -85%,
    // never the USD pair's -95% ($1 vs $20).
    expect(discountPercentForPrices(350, 54)).toBe(85);
    expect(discountPercentForPrices(1050, 54)).toBe(95);
    expect(discountPercentForPrices(20, 1)).toBe(95);
    expect(discountPercentForPrices(350, 350)).toBe(0);
    expect(discountPercentForPrices(350, 400)).toBe(0);
    expect(discountPercentForPrices(null, 54)).toBe(0);
    expect(discountPercentForPrices(350, undefined)).toBe(0);
    expect(discountPercentForPrices(NaN, 54)).toBe(0);
  });
  it("invalid ladder prices are rejected", () => expect(() => introLadderPriceUsd(NaN, 1)).toThrow("Invalid subscription promotion"));
  it("unified ladder: Egypt is on the same $1/$2/$6 ladder, then EGP 350/1050/2100", () => {
    // Egypt pays the EGP equivalent of each ladder step (kashier.server
    // ladderStepEgp), then the fixed local regular price from month four.
    expect([egyptPriceOf("plus", "monthly"), egyptPriceOf("pro", "monthly"), egyptPriceOf("ultra", "monthly")]).toEqual([350, 1050, 2100]);
    expect([EGYPT_PLAN_PRICES_EGP.plus.yearly, EGYPT_PLAN_PRICES_EGP.pro.yearly, EGYPT_PLAN_PRICES_EGP.ultra.yearly]).toEqual([3500, 10500, 21000]);
    expect([PLAN_PRICES.plus.monthly, PLAN_PRICES.pro.monthly, PLAN_PRICES.ultra.monthly]).toEqual([20, 60, 120]);
    // No rogue prices anywhere in the catalogue.
    const all = [...Object.values(PLAN_PRICES), ...Object.values(EGYPT_PLAN_PRICES_EGP)].flatMap((r) => Object.values(r));
    for (const rogue of [0, 10, 29, 99, 75, 499, 699, 1499, 4999]) expect(all).not.toContain(rogue);
  });
});
