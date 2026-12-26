import { describe, expect, it } from "vitest";
import { EGYPT_PLAN_PRICES_EGP, INTRO_LADDERS_USD, PLAN_PRICES, egyptPriceOf, introLadderPriceUsd, introLadderUsd, introStepDiscountPercent, introStepUsd, priceOf } from "./plans";

describe("plan prices", () => {
  it("Plus costs $20 monthly", () => expect(priceOf("plus", "monthly")).toBe(20));
  it("Plus costs $199 yearly", () => expect(priceOf("plus", "yearly")).toBe(199));
  it("Pro costs $60 monthly", () => expect(priceOf("pro", "monthly")).toBe(60));
  it("Ultra costs $120 monthly", () => expect(priceOf("ultra", "monthly")).toBe(120));
  it("Pro costs $599 yearly", () => expect(priceOf("pro", "yearly")).toBe(599));
  it("Ultra costs $999 yearly", () => expect(priceOf("ultra", "yearly")).toBe(999));
  it("unknown tiers are rejected", () => expect(priceOf("free", "monthly")).toBeNull());
  it("intro ladder is per tier: Plus $1/$2/$6, Pro $5/$10/$18, Ultra $10/$20/$36, then the regular price", () => {
    expect(INTRO_LADDERS_USD).toEqual({ plus: [1, 2, 6], pro: [5, 10, 18], ultra: [10, 20, 36] });
    for (const [tier, full, ladder] of [["plus", 20, [1, 2, 6]], ["pro", 60, [5, 10, 18]], ["ultra", 120, [10, 20, 36]]] as const) {
      expect([...introLadderUsd(tier)]).toEqual(ladder);
      expect([1, 2, 3].map((step) => introStepUsd(tier, step))).toEqual(ladder);
      expect([0, null, undefined, 4].map((step) => introStepUsd(tier, step))).toEqual([null, null, null, null]);
      expect([1, 2, 3, null].map((step) => introLadderPriceUsd(tier, full, step))).toEqual([...ladder, full]);
    }
    // No tier is ever priced on another tier's ladder.
    expect(introStepUsd("pro", 1)).not.toBe(introStepUsd("plus", 1));
    expect(() => introLadderUsd("free")).toThrow("Invalid subscription promotion");
  });
  it("ladder discount percent is clamped to 0..99 per tier/step", () => {
    expect([1, 2, 3].map((step) => introStepDiscountPercent("plus", 20, step))).toEqual([95, 90, 70]);
    expect([1, 2, 3].map((step) => introStepDiscountPercent("pro", 60, step))).toEqual([92, 83, 70]);
    expect([1, 2, 3].map((step) => introStepDiscountPercent("ultra", 120, step))).toEqual([92, 83, 70]);
    expect(introStepDiscountPercent("plus", 20, null)).toBe(0);
    expect(introStepDiscountPercent("plus", 6, 3)).toBe(0);
  });
  it("invalid ladder prices are rejected", () => expect(() => introLadderPriceUsd("plus", NaN, 1)).toThrow("Invalid subscription promotion"));
  it("Egypt is on the same per-tier ladder, then EGP 350/1050/2100 monthly and 3500/10500/21000 yearly", () => {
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
