import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/keys/providerKey.server", () => ({
  getProviderKey: vi.fn(async () => null),
}));

import { sendCeyoWebhook, SVIX_FREE_MONTHLY_CAP, svixCapReached } from "./svix.server";

describe("svix outgoing webhooks", () => {
  it("is a fail-soft no-op when no key is configured", async () => {
    await expect(sendCeyoWebhook("u1", "subscription.activated", { plan: "plus" }))
      .resolves.toEqual({ sent: false, reason: "not_configured" });
  });
  it("keeps the lifecycle events fail-soft without a key", async () => {
    await expect(sendCeyoWebhook("u1", "payment.failed", { provider: "dodo" }))
      .resolves.toEqual({ sent: false, reason: "not_configured" });
    await expect(sendCeyoWebhook("u1", "subscription.cancelled", { provider: "dodo" }))
      .resolves.toEqual({ sent: false, reason: "not_configured" });
  });
  it("caps at the free plan monthly limit", () => {
    expect(SVIX_FREE_MONTHLY_CAP).toBe(50_000);
    expect(svixCapReached(new Date("2027-01-15T00:00:00Z"))).toBe(false);
  });
});
