import { describe, expect, it } from "vitest";
import { EGYPT_PLAN_PRICES_EGP, FIRST_MONTH_USD, INTRO_LADDER_USD, PLAN_PRICES, discountPercentForPrices, egyptPriceOf, firstMonthDiscountPercent, firstMonthPriceUsd, introLadderPriceUsd, introStepDiscountPercent, introStepUsd, kashierOrderAmounts, priceOf, resolveServerPrice } from "./plans";

describe("plan prices", () => { it("badge percent pair-derived", () => { expect(discountPercentForPrices(350,54)).toBe(85); expect(discountPercentForPrices(350,350)).toBe(0); });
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

describe("resolveServerPrice (single server source of truth)", () => {
  // Fixture server rate only; Egypt regular prices must not depend on it.
  const RATE = 50;
  const eg = (tier: string, interval: string, introStep: number | null = null, egpPerUsd: number | null = RATE) =>
    resolveServerPrice({ country: "EG", tier, interval, introStep, provider: "kashier", egpPerUsd });
  const nonEg = (tier: string, interval: string, introStep: number | null = null) =>
    resolveServerPrice({ country: "US", tier, interval, introStep, provider: "kashier", egpPerUsd: RATE });

  it("Egypt regular monthly/yearly is the fixed EGP table for every tier, rate-independent", () => {
    for (const [tier, monthly, yearly] of [["plus", 350, 3500], ["pro", 1050, 10500], ["ultra", 2100, 21000]] as const) {
      for (const rate of [null, 50, 53.9, 999]) {
        expect(eg(tier, "monthly", null, rate)).toMatchObject({ amount: monthly, fullAmount: monthly, currency: "EGP", country: "EG" });
        expect(eg(tier, "yearly", null, rate)).toMatchObject({ amount: yearly, fullAmount: yearly, currency: "EGP" });
      }
    }
  });

  it("Egypt intro months 1/2/3 are the $1/$2/$6 ladder EGP equivalent; month 4+ is fixed EGP (strikethrough = 350/1050/2100, never FX of $20/$60/$120)", () => {
    for (const [tier, regular] of [["plus", 350], ["pro", 1050], ["ultra", 2100]] as const) {
      expect([1, 2, 3].map((step) => eg(tier, "monthly", step)?.amount)).toEqual([50, 100, 300]);
      expect([1, 2, 3].map((step) => eg(tier, "monthly", step)?.fullAmount)).toEqual([regular, regular, regular]);
      expect(eg(tier, "monthly", null)?.amount).toBe(regular);
      expect(eg(tier, "monthly", 4)?.amount).toBe(regular);
    }
    // The reported live bug, at the reported ~53.9 rate: Pro month 2 may
    // charge the $2 equivalent, but the regular price beside it is 1,050.
    const bug = resolveServerPrice({ country: "EG", tier: "pro", interval: "monthly", introStep: 2, provider: "kashier", egpPerUsd: 53.9 });
    expect(bug).toMatchObject({ amount: 108, fullAmount: 1050, currency: "EGP" });
  });

  it("yearly never gets an intro step, in Egypt or elsewhere", () => {
    for (const step of [1, 2, 3]) {
      expect(eg("pro", "yearly", step)).toMatchObject({ amount: 10500, introStep: null });
      expect(nonEg("pro", "yearly", step)).toMatchObject({ amount: 599 * RATE, introStep: null });
    }
  });

  it("non-Egypt Kashier (Dodo paused) converts the USD catalogue; Dodo quotes USD ladder/regular", () => {
    expect(nonEg("plus", "monthly")).toMatchObject({ amount: 1000, fullAmount: 1000, currency: "EGP", usd: 20 });
    expect(nonEg("ultra", "yearly")).toMatchObject({ amount: 999 * RATE, currency: "EGP" });
    expect([1, 2, 3].map((step) => nonEg("pro", "monthly", step)?.amount)).toEqual([50, 100, 300]);
    expect(nonEg("pro", "monthly", 2)?.fullAmount).toBe(3000);
    const dodo = (step: number | null) => resolveServerPrice({ country: "DE", tier: "pro", interval: "monthly", introStep: step, provider: "dodo" });
    expect([1, 2, 3, null].map((step) => dodo(step)?.amount)).toEqual([1, 2, 6, 60]);
    expect(dodo(null)).toMatchObject({ currency: "USD", fullAmount: 60 });
  });

  it("unknown country / unsold plan / missing rate fail closed (null), never a fallback price", () => {
    for (const country of [null, undefined, "", "XX", "xx", "EGY", "E1"]) {
      expect(resolveServerPrice({ country, tier: "pro", interval: "monthly", provider: "kashier", egpPerUsd: RATE })).toBeNull();
    }
    expect(eg("free", "monthly")).toBeNull();
    expect(eg("pro", "monthly", 1, null)).toBeNull(); // intro step needs the server rate
    expect(resolveServerPrice({ country: "US", tier: "pro", interval: "monthly", provider: "kashier", egpPerUsd: null })).toBeNull();
    expect(resolveServerPrice({ country: "eg", tier: "pro", interval: "monthly", provider: "kashier" })).toMatchObject({ country: "EG", amount: 1050 });
  });

  it("kashierOrderAmounts matches the quote resolver (checkout cannot drift from plans)", () => {
    expect(kashierOrderAmounts({ country: "EG", tier: "pro", interval: "monthly", egpPerUsd: RATE }))
      .toEqual({ country: "EG", fullUsd: 60, fullAmount: 1050, stepEgp: [50, 100, 300] });
    expect(kashierOrderAmounts({ country: "EG", tier: "ultra", interval: "yearly" }))
      .toEqual({ country: "EG", fullUsd: 999, fullAmount: 21000, stepEgp: [21000, 21000, 21000] });
    expect(kashierOrderAmounts({ country: "EG", tier: "plus", interval: "monthly", gift: true }))
      .toEqual({ country: "EG", fullUsd: 20, fullAmount: 350, stepEgp: [350, 350, 350] });
    expect(kashierOrderAmounts({ country: null, tier: "plus", interval: "monthly", egpPerUsd: RATE })).toBeNull();
    expect(kashierOrderAmounts({ country: "", tier: "plus", interval: "monthly", egpPerUsd: RATE })).toBeNull();
  });
});
