import { beforeEach, describe, expect, it, vi } from "vitest";

const plugin = vi.hoisted(() => ({
  purchase: vi.fn(),
  purchaseGift: vi.fn(),
  restore: vi.fn(),
  platform: "web",
  native: false,
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => plugin.native, getPlatform: () => plugin.platform },
  registerPlugin: () => ({ purchase: plugin.purchase, purchaseGift: plugin.purchaseGift, restore: plugin.restore }),
}));

import { isPlayApp, pendingPlayPurchases, playGiftUnsupported, purchasePlay, purchasePlayGift } from "./playBilling";

describe("playGiftUnsupported", () => {
  it.each([
    [{ code: "UNIMPLEMENTED", message: "x" }, true],
    [{ code: "unimplemented", message: "" }, true],
    [{ message: "not implemented on this build" }, true],
    [{ message: "Method not implemented" }, true],
    // "NOT_IMPLEMENTED" (underscore) does NOT match the /unimplemented|not implemented/ check.
    [{ code: "NOT_IMPLEMENTED" }, false],
    [{ code: "UNAVAILABLE", message: "billing unavailable" }, false],
    [{ code: "USER_CANCELLED", message: "cancelled" }, false],
    [{ message: "network error" }, false],
    [null, false],
    [undefined, false],
    ["unimplemented", true],
    ["something else", false],
    [42, false],
  ])("classifies %j -> %s", (error, expected) => {
    expect(playGiftUnsupported(error)).toBe(expected);
  });
});

describe("isPlayApp", () => {
  it("is true only on native Android", () => {
    plugin.native = false; plugin.platform = "web";
    expect(isPlayApp()).toBe(false);
    plugin.native = true; plugin.platform = "ios";
    expect(isPlayApp()).toBe(false);
    plugin.native = true; plugin.platform = "android";
    expect(isPlayApp()).toBe(true);
    plugin.native = false; plugin.platform = "android";
    expect(isPlayApp()).toBe(false);
    plugin.native = false; plugin.platform = "web";
  });
});

describe("purchasePlay", () => {
  beforeEach(() => { plugin.native = true; plugin.platform = "android"; });
  it("passes product, account and the default offer to the plugin", async () => {
    plugin.purchase.mockResolvedValueOnce({ purchaseToken: "tok-1" });
    await expect(purchasePlay("sub_monthly", "user-1")).resolves.toBe("tok-1");
    expect(plugin.purchase).toHaveBeenCalledWith({ productId: "sub_monthly", accountId: "user-1", offerId: "intro-ladder-per-tier" });
  });

  it("passes an explicit offer id through", async () => {
    plugin.purchase.mockResolvedValueOnce({ purchaseToken: "tok-2" });
    await expect(purchasePlay("sub_yearly", "user-2", "yearly-offer")).resolves.toBe("tok-2");
    expect(plugin.purchase).toHaveBeenCalledWith({ productId: "sub_yearly", accountId: "user-2", offerId: "yearly-offer" });
  });

  it("propagates a plugin failure", async () => {
    plugin.purchase.mockRejectedValueOnce(new Error("billing down"));
    await expect(purchasePlay("sub_monthly", "user-1")).rejects.toThrow("billing down");
  });
});

describe("purchasePlayGift", () => {
  beforeEach(() => { plugin.native = true; plugin.platform = "android"; });
  it("buys a gift without an offer id", async () => {
    plugin.purchaseGift.mockResolvedValueOnce({ purchaseToken: "gift-1" });
    await expect(purchasePlayGift("gift_100", "user-1")).resolves.toBe("gift-1");
    expect(plugin.purchaseGift).toHaveBeenCalledWith({ productId: "gift_100", accountId: "user-1" });
  });
});

describe("pendingPlayPurchases", () => {
  beforeEach(() => { plugin.native = true; plugin.platform = "android"; });
  it("keeps only purchases with a usable token", async () => {
    plugin.restore.mockResolvedValueOnce({ purchases: [
      { purchaseToken: "0123456789", productId: "a" },
      { purchaseToken: "short", productId: "b" },
      { purchaseToken: "", productId: "c" },
      { productId: "d" },
      { purchaseToken: "01234567890", productId: "e" },
    ] });
    await expect(pendingPlayPurchases()).resolves.toEqual([
      { purchaseToken: "0123456789", productId: "a" },
      { purchaseToken: "01234567890", productId: "e" },
    ]);
  });

  it("returns an empty list when restore fails or returns nothing", async () => {
    plugin.restore.mockRejectedValueOnce(new Error("no billing"));
    await expect(pendingPlayPurchases()).resolves.toEqual([]);
    plugin.restore.mockResolvedValueOnce({ purchases: null });
    await expect(pendingPlayPurchases()).resolves.toEqual([]);
    plugin.restore.mockResolvedValueOnce({});
    await expect(pendingPlayPurchases()).resolves.toEqual([]);
  });
});
