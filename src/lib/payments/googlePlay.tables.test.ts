import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** googlePlay.server: Play Developer API verification, acknowledgement, gifts. */

const dbState = vi.hoisted(() => ({
  existing: null as Record<string, unknown> | null,
  upserts: [] as unknown[],
  rpcCalls: [] as Array<{ name: string; args: unknown }>,
  rpcError: null as Error | null,
  createGiftError: null as Error | null,
}));
vi.mock("jose", () => ({
  importPKCS8: async () => "key-obj",
  SignJWT: class {
    setProtectedHeader() { return this; }
    setIssuer() { return this; }
    setAudience() { return this; }
    setIssuedAt() { return this; }
    setExpirationTime() { return this; }
    async sign() { return "jwt-assertion"; }
  },
}));
vi.mock("./playCredentials.server", () => ({
  googlePlayConfiguration: async () => ({
    raw: JSON.stringify({ client_email: "sa@example.iam.gserviceaccount.com", private_key: "-----BEGIN PRIVATE KEY-----\nMII\n-----END PRIVATE KEY-----\n" }),
    pkg: "si.ceyo.app",
  }),
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    rpc: async (name: string, args: unknown) => {
      dbState.rpcCalls.push({ name, args });
      if (name === "create_gift_card_order" && dbState.createGiftError) {
        return { data: null, error: dbState.createGiftError };
      }
      if (name === "settle_payment_order" && dbState.rpcError) {
        return { data: null, error: dbState.rpcError };
      }
      return { data: true, error: null };
    },
    from: (table: string) => ({
      upsert: async (row: unknown) => {
        dbState.upserts.push(row);
        return { error: null };
      },
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: dbState.existing }) }),
      }),
    }),
  },
}));

import { restorePlayPurchase, verifyPlayGift, verifyPlayPurchase } from "./googlePlay.server";

const subBody = (over: Record<string, unknown> = {}) => ({
  subscriptionState: "SUBSCRIPTION_STATE_ACTIVE",
  acknowledgementState: "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED",
  lineItems: [{ productId: "ceyo_plus_monthly", expiryTime: "2099-01-01T00:00:00.000Z" }],
  externalAccountIdentifiers: { obfuscatedExternalAccountId: "u1" },
  ...over,
});

beforeEach(() => {
  dbState.existing = null;
  dbState.upserts = [];
  dbState.rpcCalls = [];
  dbState.rpcError = null;
  dbState.createGiftError = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "https://oauth2.googleapis.com/token") {
        return new Response(JSON.stringify({ access_token: "play-access" }), { status: 200 });
      }
      if (url.includes("/purchases/subscriptionsv2/")) {
        return new Response(JSON.stringify(subBody()), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("verifyPlayPurchase", () => {
  it("rejects an unavailable plan before any network call", async () => {
    await expect(verifyPlayPurchase("u1", "plus", "weekly" as never, "tok")).rejects.toThrow("This plan is not available");
    expect(global.fetch).not.toHaveBeenCalled();
  });
  it("throws when the token exchange has no access token", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })),
    );
    await expect(verifyPlayPurchase("u1", "plus", "monthly", "tok")).rejects.toThrow("Google Play sign-in failed");
  });
  it("throws when the subscription lookup fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "https://oauth2.googleapis.com/token") {
          return new Response(JSON.stringify({ access_token: "play-access" }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 404 });
      }),
    );
    await expect(verifyPlayPurchase("u1", "plus", "monthly", "tok")).rejects.toThrow("Purchase could not be verified");
  });
  it.each([
    ["SUBSCRIPTION_STATE_CANCELED", "canceled subscription"],
    ["SUBSCRIPTION_STATE_EXPIRED", "expired subscription"],
    ["SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED", "pending-cancelled subscription"],
    [undefined, "missing state"],
  ])("rejects a non-active subscription (%s)", async (state) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "https://oauth2.googleapis.com/token") {
          return new Response(JSON.stringify({ access_token: "play-access" }), { status: 200 });
        }
        return new Response(JSON.stringify(subBody({ subscriptionState: state })), { status: 200 });
      }),
    );
    await expect(verifyPlayPurchase("u1", "plus", "monthly", "tok")).rejects.toThrow("Purchase could not be verified");
  });
  it("accepts a subscription in its grace period", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "https://oauth2.googleapis.com/token") {
          return new Response(JSON.stringify({ access_token: "play-access" }), { status: 200 });
        }
        return new Response(JSON.stringify(subBody({ subscriptionState: "SUBSCRIPTION_STATE_IN_GRACE_PERIOD" })), { status: 200 });
      }),
    );
    const out = await verifyPlayPurchase("u1", "plus", "monthly", "tok-abc");
    expect(out.orderId).toMatch(/^play_[0-9a-f]{40}$/);
  });
  it("rejects a product that does not match the expected plan", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "https://oauth2.googleapis.com/token") {
          return new Response(JSON.stringify({ access_token: "play-access" }), { status: 200 });
        }
        return new Response(JSON.stringify(subBody({ lineItems: [{ productId: "ceyo_pro_monthly", expiryTime: "2099-01-01T00:00:00.000Z" }] })), { status: 200 });
      }),
    );
    await expect(verifyPlayPurchase("u1", "plus", "monthly", "tok")).rejects.toThrow("Purchase could not be verified");
  });
  it("rejects a purchase owned by another user", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "https://oauth2.googleapis.com/token") {
          return new Response(JSON.stringify({ access_token: "play-access" }), { status: 200 });
        }
        return new Response(
          JSON.stringify(subBody({ externalAccountIdentifiers: { obfuscatedExternalAccountId: "u2" } })),
          { status: 200 },
        );
      }),
    );
    await expect(verifyPlayPurchase("u1", "plus", "monthly", "tok")).rejects.toThrow("Purchase could not be verified");
  });
  it("verifies, upserts the order and settles it once", async () => {
    const out = await verifyPlayPurchase("u1", "plus", "monthly", "tok-abc");
    expect(out.orderId).toMatch(/^play_[0-9a-f]{40}$/);
    expect(dbState.upserts).toHaveLength(1);
    const upsert = dbState.upserts[0] as Record<string, unknown>;
    expect(upsert).toMatchObject({
      id: out.orderId,
      user_id: "u1",
      tier: "plus",
      interval: "monthly",
      amount: 20,
      currency: "USD",
      provider: "google_play",
    });
    expect(dbState.rpcCalls).toEqual([
      { name: "settle_payment_order", args: { p_order: out.orderId, p_ref: out.orderId } },
    ]);
  });
  it("the order id is a stable hash of the purchase token", async () => {
    const a = await verifyPlayPurchase("u1", "plus", "monthly", "tok-abc");
    const b = await verifyPlayPurchase("u1", "plus", "monthly", "tok-abc");
    expect(a.orderId).toBe(b.orderId);
    const c = await verifyPlayPurchase("u1", "plus", "monthly", "tok-def");
    expect(c.orderId).not.toBe(a.orderId);
  });
  it("acknowledges an unacknowledged purchase before settling", async () => {
    const ackFetch = vi.fn(async (url: string) => {
      if (url === "https://oauth2.googleapis.com/token") {
        return new Response(JSON.stringify({ access_token: "play-access" }), { status: 200 });
      }
      if (url.includes("/purchases/subscriptionsv2/")) {
        return new Response(JSON.stringify(subBody({ acknowledgementState: "ACKNOWLEDGEMENT_STATE_PENDING" })), { status: 200 });
      }
      if (url.includes(":acknowledge")) {
        return new Response("{}", { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", ackFetch);
    const out = await verifyPlayPurchase("u1", "plus", "monthly", "tok-abc");
    const ackCall = (ackFetch as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls.find(([u]) => u.includes(":acknowledge"));
    expect(ackCall).toBeDefined();
    expect(ackCall![0]).toContain("si.ceyo.app/purchases/subscriptions/ceyo_plus_monthly/tokens/tok-abc:acknowledge");
    expect(ackCall![1].method).toBe("POST");
    expect(ackCall![1].body).toBe("{}");
    expect(dbState.rpcCalls[0].name).toBe("settle_payment_order");
    expect(out.orderId).toMatch(/^play_/);
  });
  it("a 400 from acknowledge is tolerated (already acknowledged)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "https://oauth2.googleapis.com/token") {
          return new Response(JSON.stringify({ access_token: "play-access" }), { status: 200 });
        }
        if (url.includes("/purchases/subscriptionsv2/")) {
          return new Response(JSON.stringify(subBody({ acknowledgementState: "ACKNOWLEDGEMENT_STATE_PENDING" })), { status: 200 });
        }
        return new Response("{}", { status: 400 });
      }),
    );
    await expect(verifyPlayPurchase("u1", "plus", "monthly", "tok-abc")).resolves.toMatchObject({ orderId: expect.stringMatching(/^play_/) });
  });
  it("a 500 from acknowledge throws and does not settle", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "https://oauth2.googleapis.com/token") {
          return new Response(JSON.stringify({ access_token: "play-access" }), { status: 200 });
        }
        if (url.includes("/purchases/subscriptionsv2/")) {
          return new Response(JSON.stringify(subBody({ acknowledgementState: "ACKNOWLEDGEMENT_STATE_PENDING" })), { status: 200 });
        }
        return new Response("{}", { status: 500 });
      }),
    );
    await expect(verifyPlayPurchase("u1", "plus", "monthly", "tok-abc")).rejects.toThrow("Google Play could not confirm the purchase");
    expect(dbState.rpcCalls).toHaveLength(0);
  });
});

describe("restorePlayPurchase", () => {
  it("recovers any Ceyo product, not just one tier", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "https://oauth2.googleapis.com/token") {
          return new Response(JSON.stringify({ access_token: "play-access" }), { status: 200 });
        }
        return new Response(JSON.stringify(subBody({ lineItems: [{ productId: "ceyo_ultra_yearly", expiryTime: "2099-01-01T00:00:00.000Z" }] })), { status: 200 });
      }),
    );
    const out = await restorePlayPurchase("u1", "tok-abc");
    expect(out.orderId).toMatch(/^play_/);
    expect((dbState.upserts[0] as Record<string, unknown>).tier).toBe("ultra");
    expect((dbState.upserts[0] as Record<string, unknown>).interval).toBe("yearly");
  });
  it("rejects a non-Ceyo product id", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "https://oauth2.googleapis.com/token") {
          return new Response(JSON.stringify({ access_token: "play-access" }), { status: 200 });
        }
        return new Response(JSON.stringify(subBody({ lineItems: [{ productId: "other_app_pro", expiryTime: "2099-01-01T00:00:00.000Z" }] })), { status: 200 });
      }),
    );
    await expect(restorePlayPurchase("u1", "tok-abc")).rejects.toThrow("Purchase could not be verified");
  });
});

describe("verifyPlayGift", () => {
  const giftBody = (over: Record<string, unknown> = {}) => ({
    purchaseState: 0,
    consumptionState: 0,
    orderId: "GPA.1234",
    obfuscatedExternalAccountId: "u1",
    ...over,
  });
  const stubGiftFetch = (purchase: Record<string, unknown>, consumeStatus = 200) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "https://oauth2.googleapis.com/token") {
          return new Response(JSON.stringify({ access_token: "play-access" }), { status: 200 });
        }
        if (url.includes("/purchases/products/")) {
          if (url.endsWith(":consume")) return new Response("{}", { status: consumeStatus });
          return new Response(JSON.stringify(purchase), { status: 200 });
        }
        return new Response("{}", { status: 200 });
      }),
    );
  };
  it("rejects an unavailable plan", async () => {
    await expect(verifyPlayGift("u1", "plus", "weekly" as never, "tok")).rejects.toThrow("This plan is not available");
  });
  it("rejects an unconsumed-but-not-purchased state", async () => {
    stubGiftFetch(giftBody({ purchaseState: 1 }));
    await expect(verifyPlayGift("u1", "plus", "monthly", "tok")).rejects.toThrow("Purchase could not be verified");
  });
  it("rejects a gift bought by another user", async () => {
    stubGiftFetch(giftBody({ obfuscatedExternalAccountId: "u2" }));
    await expect(verifyPlayGift("u1", "plus", "monthly", "tok")).rejects.toThrow("Purchase could not be verified");
  });
  it("rejects when the same token already made a non-gift order", async () => {
    dbState.existing = { user_id: "u1", purpose: "subscription" };
    stubGiftFetch(giftBody());
    await expect(verifyPlayGift("u1", "plus", "monthly", "tok")).rejects.toThrow("Purchase could not be verified");
  });
  it("rejects when the same token already made another user's gift", async () => {
    dbState.existing = { user_id: "u2", purpose: "gift" };
    stubGiftFetch(giftBody());
    await expect(verifyPlayGift("u1", "plus", "monthly", "tok")).rejects.toThrow("Purchase could not be verified");
  });
  it("creates and settles a gift order, then consumes the purchase", async () => {
    stubGiftFetch(giftBody());
    const out = await verifyPlayGift("u1", "plus", "monthly", "tok-gift");
    expect(out.orderId).toMatch(/^play_gift_[0-9a-f]{40}$/);
    expect(dbState.rpcCalls.map((c) => c.name)).toEqual(["create_gift_card_order", "settle_payment_order"]);
    const createArgs = dbState.rpcCalls[0].args as Record<string, unknown>;
    expect(createArgs).toMatchObject({
      p_user: "u1",
      p_order: out.orderId,
      p_tier: "plus",
      p_interval: "monthly",
      p_amount: 20,
      p_currency: "USD",
      p_provider: "google_play",
      p_method: "google_play",
    });
    expect(typeof createArgs.p_code).toBe("string");
    expect((createArgs.p_code as string)).toMatch(/^CEYO-/);
    expect(dbState.rpcCalls[1].args).toEqual({ p_order: out.orderId, p_ref: "GPA.1234" });
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>;
    const consumeCall = (fetchMock as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls.find(([u]) => u.endsWith(":consume"));
    expect(consumeCall).toBeDefined();
    expect(consumeCall![1].method).toBe("POST");
  });
  it("does not create a second gift order when the token was already used", async () => {
    dbState.existing = { user_id: "u1", purpose: "gift", tier: "plus", interval: "monthly", provider: "google_play" };
    stubGiftFetch(giftBody());
    const out = await verifyPlayGift("u1", "plus", "monthly", "tok-gift");
    expect(dbState.rpcCalls.map((c) => c.name)).toEqual(["settle_payment_order"]);
    expect(out.orderId).toMatch(/^play_gift_/);
  });
  it("skips the consume call when the purchase is already consumed", async () => {
    stubGiftFetch(giftBody({ consumptionState: 1 }));
    await verifyPlayGift("u1", "plus", "monthly", "tok-gift");
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>;
    const calls = (fetchMock as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls;
    expect(calls.some(([u]) => u.endsWith(":consume"))).toBe(false);
  });
  it("a 400 from consume is tolerated", async () => {
    stubGiftFetch(giftBody(), 400);
    await expect(verifyPlayGift("u1", "plus", "monthly", "tok-gift")).resolves.toMatchObject({ orderId: expect.stringMatching(/^play_gift_/) });
  });
  it("a 500 from consume throws", async () => {
    stubGiftFetch(giftBody(), 500);
    await expect(verifyPlayGift("u1", "plus", "monthly", "tok-gift")).rejects.toThrow("Google Play could not confirm the purchase");
  });
  it("throws when the gift order cannot be created", async () => {
    dbState.createGiftError = new Error("rpc failed");
    stubGiftFetch(giftBody());
    await expect(verifyPlayGift("u1", "plus", "monthly", "tok-gift")).rejects.toThrow("Gift card could not be created");
  });
  it("throws when the gift order cannot be settled", async () => {
    dbState.rpcError = new Error("settle failed");
    stubGiftFetch(giftBody());
    await expect(verifyPlayGift("u1", "plus", "monthly", "tok-gift")).rejects.toThrow("Gift card could not be activated");
  });
  it("uses the order id as the settle ref when Play returns no order id", async () => {
    stubGiftFetch(giftBody({ orderId: undefined }));
    const out = await verifyPlayGift("u1", "plus", "monthly", "tok-gift");
    expect(dbState.rpcCalls[1].args).toEqual({ p_order: out.orderId, p_ref: out.orderId });
  });
});
