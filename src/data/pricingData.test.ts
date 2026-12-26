import { describe, expect, it } from "vitest";
import * as pricingData from "./pricingData";
import { PLANS, getPlan } from "./pricingData";

describe("pricingData shim", () => {
  it("exposes only the current Plus/Pro/Ultra catalogue", () => {
    expect(PLANS.map((p) => [p.tier, p.monthlyPrice])).toEqual([
      ["plus", 20],
      ["pro", 60],
      ["ultra", 120],
    ]);
    expect(getPlan("plus")?.egyptMonthlyPrice).toBe(350);
    expect(PLANS.map((p) => p.egyptYearlyPrice)).toEqual([3500, 10500, 21000]);
  });
  it("exports no free-trial offer (per-tier monthly intro ladder, then regular)", () => {
    expect(pricingData).not.toHaveProperty("TRIAL");
  });
});
