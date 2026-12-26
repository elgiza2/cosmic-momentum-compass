import { describe, expect, it } from "vitest";
import { PLAY_CATALOG, PLAY_INTRO_LADDER_OFFER, playIntroRelativeDiscount, playOfferPayload } from "./playCatalog";
describe("Play intro-ladder subscription promotion", () => {
  it("charges each tier's ladder (Plus $1/$2/$6, Pro $5/$10/$18, Ultra $10/$20/$36), then regular pricing", () => {
    expect(PLAY_CATALOG.filter(p => p.interval === "monthly").map(p => [p.ladderUsd, p.recurringUsd])).toEqual([[[1, 2, 6], 20], [[5, 10, 18], 60], [[10, 20, 36], 120]]);
    expect(PLAY_INTRO_LADDER_OFFER.offerId).toBe("intro-ladder-per-tier");
    expect(PLAY_INTRO_LADDER_OFFER.phasesByTier.plus.map(p => p.introductoryUsd)).toEqual([1, 2, 6]);
    expect(PLAY_INTRO_LADDER_OFFER.phasesByTier.pro.map(p => p.introductoryUsd)).toEqual([5, 10, 18]);
    expect(PLAY_INTRO_LADDER_OFFER.phasesByTier.ultra.map(p => p.introductoryUsd)).toEqual([10, 20, 36]);
  });
  it("discounts through three one-month phases to the tier's ladder prices", () => {
    const offer = playOfferPayload("ceyo_plus_monthly", ["US", "EG"]);
    expect(offer.offerId).toBe("intro-ladder-per-tier");
    expect(offer.phases).toEqual([
      { duration: "P1M", recurrenceCount: 1, regionalConfigs: [{ regionCode: "US", relativeDiscount: 0.95 }, { regionCode: "EG", relativeDiscount: 0.95 }] },
      { duration: "P1M", recurrenceCount: 1, regionalConfigs: [{ regionCode: "US", relativeDiscount: 0.9 }, { regionCode: "EG", relativeDiscount: 0.9 }] },
      { duration: "P1M", recurrenceCount: 1, regionalConfigs: [{ regionCode: "US", relativeDiscount: 0.7 }, { regionCode: "EG", relativeDiscount: 0.7 }] },
    ]);
    // Each phase lands on its step price at the USD reference price.
    for (const [recurring, ladder, discounts] of [[20, [1, 2, 6], [0.95, 0.9, 0.7]], [60, [5, 10, 18], null], [120, [10, 20, 36], null]] as const) {
      const phases = playOfferPayload(`ceyo_${recurring === 20 ? "plus" : recurring === 60 ? "pro" : "ultra"}_monthly`, ["US"]).phases;
      expect(phases.map(ph => recurring * (1 - ph.regionalConfigs[0].relativeDiscount))).toEqual(ladder.map(v => expect.closeTo(v)));
      if (discounts) expect(phases.map(ph => ph.regionalConfigs[0].relativeDiscount)).toEqual(discounts);
    }
    expect(playIntroRelativeDiscount(60, 5)).toBeCloseTo(1 - 5 / 60);
    expect(() => playIntroRelativeDiscount(6, 6)).toThrow();
  });
  it("leaves the annual subscription undiscounted", () => {
    expect(PLAY_CATALOG.find(p => p.productId === "ceyo_plus_yearly")?.recurringUsd).toBe(199);
    expect(PLAY_CATALOG.find(p => p.productId === "ceyo_plus_yearly")?.ladderUsd).toBeNull();
    expect(PLAY_CATALOG.find(p => p.productId === "ceyo_plus_yearly")?.introductoryUsd).toBeNull();
    expect(() => playOfferPayload("ceyo_plus_yearly", ["US"])).toThrow();
  });
  it("requires a new subscriber to prevent repeated ladder months", () => {
    expect(playOfferPayload("ceyo_pro_monthly", ["US"]).targeting).toEqual({ acquisitionRule: { scope: { anySubscriptionInApp: {} } } });
  });
});
