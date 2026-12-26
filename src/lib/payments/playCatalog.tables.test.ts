import { describe, expect, it } from "vitest";
import {
  PLAY_CATALOG,
  PLAY_INTRO_LADDER_OFFER,
  PLAY_GIFT_CATALOG,
  playIntroRelativeDiscount,
  playOfferPayload,
} from "./playCatalog";

describe("PLAY_CATALOG", () => {
  it("has one entry per tier and interval", () => {
    expect(PLAY_CATALOG).toHaveLength(6);
    expect(PLAY_CATALOG.map((p) => `${p.tier}_${p.interval}`)).toEqual([
      "plus_monthly",
      "plus_yearly",
      "pro_monthly",
      "pro_yearly",
      "ultra_monthly",
      "ultra_yearly",
    ]);
  });
  it.each([
    ["plus", "monthly", "Ceyo Plus", "ceyo_plus_monthly", "P1M", 20, 1],
    ["plus", "yearly", "Ceyo Plus Annual", "ceyo_plus_yearly", "P1Y", 199, null],
    ["pro", "monthly", "Ceyo Pro", "ceyo_pro_monthly", "P1M", 60, 5],
    ["pro", "yearly", "Ceyo Pro Annual", "ceyo_pro_yearly", "P1Y", 599, null],
    ["ultra", "monthly", "Ceyo Ultra", "ceyo_ultra_monthly", "P1M", 120, 10],
    ["ultra", "yearly", "Ceyo Ultra Annual", "ceyo_ultra_yearly", "P1Y", 999, null],
  ])(
    "catalog %s/%s: %s, %s, %s, $%s, intro $%s",
    (tier, interval, title, productId, period, usd, intro) => {
      const row = PLAY_CATALOG.find((p) => p.tier === tier && p.interval === interval)!;
      expect(row.title).toBe(title);
      expect(row.productId).toBe(productId);
      expect(row.basePlanId).toBe(interval);
      expect(row.billingPeriodDuration).toBe(period);
      expect(row.recurringUsd).toBe(usd);
      expect(row.introductoryUsd).toBe(intro);
    },
  );
  it("all product ids are unique", () => {
    const ids = PLAY_CATALOG.map((p) => p.productId);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("PLAY_INTRO_LADDER_OFFER", () => {
  it("is a per-tier three-phase offer on the monthly base plan", () => {
    expect(PLAY_INTRO_LADDER_OFFER.offerId).toBe("intro-ladder-per-tier");
    expect(PLAY_INTRO_LADDER_OFFER.basePlanId).toBe("monthly");
    expect(PLAY_INTRO_LADDER_OFFER.phasesByTier).toEqual({
      plus: [1, 2, 6].map((introductoryUsd) => ({ duration: "P1M", recurrenceCount: 1, introductoryUsd })),
      pro: [5, 10, 18].map((introductoryUsd) => ({ duration: "P1M", recurrenceCount: 1, introductoryUsd })),
      ultra: [10, 20, 36].map((introductoryUsd) => ({ duration: "P1M", recurrenceCount: 1, introductoryUsd })),
    });
    expect(playIntroRelativeDiscount(20, 1)).toBe(0.95);
    expect(playIntroRelativeDiscount(60, 5)).toBeCloseTo(1 - 5 / 60);
    expect(playIntroRelativeDiscount(120, 36)).toBe(0.7);
  });
});

describe("playOfferPayload", () => {
  it("builds the Play offer payload for a monthly product", () => {
    const payload = playOfferPayload("ceyo_plus_monthly", ["US", "EG"]);
    expect(payload.packageName).toBe("si.ceyo.app");
    expect(payload.productId).toBe("ceyo_plus_monthly");
    expect(payload.basePlanId).toBe("monthly");
    expect(payload.offerId).toBe("intro-ladder-per-tier");
    expect(payload.targeting.acquisitionRule.scope.anySubscriptionInApp).toEqual({});
    expect(payload.regionalConfigs).toEqual([
      { regionCode: "US", newSubscriberAvailability: true },
      { regionCode: "EG", newSubscriberAvailability: true },
    ]);
    expect(payload.phases).toEqual([0.95, 0.9, 0.7].map((relativeDiscount) => ({
      duration: "P1M",
      recurrenceCount: 1,
      regionalConfigs: [
        { regionCode: "US", relativeDiscount },
        { regionCode: "EG", relativeDiscount },
      ],
    })));
  });
  it.each(["ceyo_pro_monthly", "ceyo_ultra_monthly"])("accepts monthly product %s", (productId) => {
    expect(playOfferPayload(productId, ["GB"]).productId).toBe(productId);
  });
  it.each(["ceyo_plus_yearly", "ceyo_pro_yearly", "ceyo_ultra_yearly", "ceyo_unknown_monthly", "", "ceyo_plus"])(
    "rejects non-monthly product %s",
    (productId) => {
      expect(() => playOfferPayload(productId as string, ["US"])).toThrow(
        "No monthly introductory offer for this product",
      );
    },
  );
  it("rejects empty regions", () => {
    expect(() => playOfferPayload("ceyo_plus_monthly", [])).toThrow("Offer regions required");
  });
  it("keeps region order", () => {
    const payload = playOfferPayload("ceyo_pro_monthly", ["EG", "US", "GB"]);
    expect(payload.regionalConfigs.map((r) => r.regionCode)).toEqual(["EG", "US", "GB"]);
    expect(payload.phases[0].regionalConfigs.map((r) => r.regionCode)).toEqual(["EG", "US", "GB"]);
  });
});

describe("PLAY_GIFT_CATALOG", () => {
  it("has one gift product per catalog entry", () => {
    expect(PLAY_GIFT_CATALOG).toHaveLength(6);
  });
  it.each([
    ["plus", "monthly", "Ceyo Plus gift card", "ceyo_gift_plus_monthly", 20],
    ["plus", "yearly", "Ceyo Plus Annual gift card", "ceyo_gift_plus_yearly", 199],
    ["pro", "monthly", "Ceyo Pro gift card", "ceyo_gift_pro_monthly", 60],
    ["pro", "yearly", "Ceyo Pro Annual gift card", "ceyo_gift_pro_yearly", 599],
    ["ultra", "monthly", "Ceyo Ultra gift card", "ceyo_gift_ultra_monthly", 120],
    ["ultra", "yearly", "Ceyo Ultra Annual gift card", "ceyo_gift_ultra_yearly", 999],
  ])("gift %s/%s: %s, %s, $%s", (tier, interval, title, productId, usd) => {
    const row = PLAY_GIFT_CATALOG.find((p) => p.tier === tier && p.interval === interval)!;
    expect(row.title).toBe(title);
    expect(row.productId).toBe(productId);
    expect(row.usd).toBe(usd);
  });
  it("gift prices always match the matching subscription price", () => {
    for (const gift of PLAY_GIFT_CATALOG) {
      const sub = PLAY_CATALOG.find((p) => p.tier === gift.tier && p.interval === gift.interval)!;
      expect(gift.usd).toBe(sub.recurringUsd);
    }
  });
});
