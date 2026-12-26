import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** dodo.server: hosted checkout creation and confirmation polling. */

const dbState = vi.hoisted(() => ({
  order: null as Record<string, unknown> | null,
  insertError: null as Error | null,
  rpcCalls: [] as Array<{ name: string; args: unknown }>,
  updates: [] as Array<{ table: string; patch: unknown; id: string }>,
  credential: "dodo-key-1" as string | null,
  rpcError: null as Error | null,
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    rpc: async (name: string, args: unknown) => {
      dbState.rpcCalls.push({ name, args });
      return dbState.rpcError ? { data: null, error: dbState.rpcError } : { data: true, error: null };
    },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: dbState.order }) }),
      }),
      insert: async (row: unknown) => {
        if (dbState.insertError) return { error: dbState.insertError };
        return { error: null };
      },
      update: (patch: unknown) => ({
        eq: (col: string, id: string) => {
          dbState.updates.push({ table, patch, id });
          // Checkout-link update chains .eq(status).select("id") and checks
          // a row actually linked (Dec 26 payment pack).
          return { eq: () => ({ select: async () => ({ data: [{ id }], error: null }) }) };
        },
      }),
    }),
  },
}));
vi.mock("@/lib/ceyo/runtimeCredentials.server", () => ({
  runtimeCredential: async () => dbState.credential,
}));

import { confirmDodo, createDodoCheckout } from "./dodo.server";

beforeEach(() => {
  dbState.order = null;
  dbState.insertError = null;
  dbState.rpcCalls = [];
  dbState.updates = [];
  dbState.credential = "dodo-key-1";
  dbState.rpcError = null;
  vi.stubEnv("DODO_MODE", "");
  vi.stubEnv("DODO_PAYMENTS_API_KEY", "");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ session_id: "sess-1", checkout_url: "https://checkout.dodopayments.com/sess-1" }), { status: 200 })),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("createDodoCheckout", () => {
  it("creates a pending USD order and returns the checkout url", async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>;
    const out = await createDodoCheckout("u1", "user@example.com", "plus", "monthly", "US", "https://ceyo.si");
    expect(out.orderId).toMatch(/^ceyo_[0-9a-f]{32}$/);
    expect(out.url).toBe("https://checkout.dodopayments.com/sess-1");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://live.dodopayments.com/checkouts");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer dodo-key-1");
    const body = JSON.parse(init.body as string);
    expect(body.product_cart).toHaveLength(1);
    expect(body.product_cart[0].quantity).toBe(1);
    expect(body.customer).toEqual({ email: "user@example.com" });
    expect(body.billing_address).toEqual({ country: "US" });
    expect(body.metadata).toEqual({ order_id: out.orderId, user_id: "u1" });
    expect(body.return_url).toBe(`https://ceyo.si/settings/plans?order=${out.orderId}`);
    expect(dbState.updates).toEqual([
      { table: "payment_orders", patch: { checkout_ref: "sess-1" }, id: out.orderId },
    ]);
  });
  it("uses the test base in test mode", async () => {
    vi.stubEnv("DODO_MODE", "test");
    await createDodoCheckout("u1", "a@b.co", "plus", "yearly", "DE", "https://ceyo.si");
    const [url] = (global.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://test.dodopayments.com/checkouts");
  });
  it("omits the customer block when no email is given", async () => {
    await createDodoCheckout("u1", "", "plus", "monthly", "US", "https://ceyo.si");
    const [, init] = (global.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body.customer).toBeUndefined();
  });
  it("omits the billing address when the country is not a 2-letter code", async () => {
    for (const country of ["", "USA", "us", "U1", "Egypt"]) {
      await createDodoCheckout("u1", "a@b.co", "plus", "monthly", country, "https://ceyo.si");
      const [, init] = (global.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.at(-1) as [string, RequestInit];
      expect(JSON.parse(init.body as string).billing_address).toBeUndefined();
    }
  });
  it("rejects an unknown tier or interval", async () => {
    await expect(createDodoCheckout("u1", "a@b.co", "mega", "monthly", "US", "https://ceyo.si")).rejects.toThrow("This plan is not available");
    await expect(createDodoCheckout("u1", "a@b.co", "plus", "weekly", "US", "https://ceyo.si")).rejects.toThrow("This plan is not available");
  });
  it("throws when the order insert fails", async () => {
    dbState.insertError = new Error("duplicate order");
    await expect(createDodoCheckout("u1", "a@b.co", "plus", "monthly", "US", "https://ceyo.si")).rejects.toThrow("duplicate order");
  });
  it("throws PaymentsUnavailable when no Dodo key exists", async () => {
    dbState.credential = null;
    await expect(createDodoCheckout("u1", "a@b.co", "plus", "monthly", "US", "https://ceyo.si")).rejects.toThrow("Dodo is not configured");
  });
  it("falls back to the env key when the Vault lookup fails", async () => {
    dbState.credential = null;
    vi.stubEnv("DODO_PAYMENTS_API_KEY", "env-dodo-key");
    const out = await createDodoCheckout("u1", "a@b.co", "plus", "monthly", "US", "https://ceyo.si");
    expect(out.url).toBe("https://checkout.dodopayments.com/sess-1");
    const [, init] = (global.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer env-dodo-key");
  });
  it("throws the Dodo error message when the checkout call fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ message: "bad product" }), { status: 400 })),
    );
    await expect(createDodoCheckout("u1", "a@b.co", "plus", "monthly", "US", "https://ceyo.si")).rejects.toThrow("bad product");
  });
  it("rejects a session without a checkout url and fails the orphan order", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ session_id: "sess-1" }), { status: 200 })));
    await expect(createDodoCheckout("u1", "a@b.co", "plus", "monthly", "US", "https://ceyo.si")).rejects.toThrow("could not start");
    expect(dbState.updates).toEqual([
      { table: "payment_orders", patch: { status: "failed" }, id: expect.stringMatching(/^ceyo_/) },
    ]);
  });
  it("throws a generic Dodo error when the failure has no message", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({}), { status: 500 })));
    await expect(createDodoCheckout("u1", "a@b.co", "plus", "monthly", "US", "https://ceyo.si")).rejects.toThrow("Dodo error 500");
  });
});

describe("confirmDodo", () => {
  it("throws when the order does not exist or belongs to someone else", async () => {
    dbState.order = null;
    await expect(confirmDodo("u1", "missing")).rejects.toThrow("Order not found");
    dbState.order = { id: "o1", status: "pending", user_id: "u2", checkout_ref: "sess-1" };
    await expect(confirmDodo("u1", "o1")).rejects.toThrow("Order not found");
  });
  it("returns the current status when the order is not pending", async () => {
    dbState.order = { id: "o1", status: "paid", user_id: "u1", checkout_ref: "sess-1" };
    await expect(confirmDodo("u1", "o1")).resolves.toEqual({ status: "paid" });
    expect(global.fetch).not.toHaveBeenCalled();
  });
  it("returns the current status when there is no checkout ref", async () => {
    dbState.order = { id: "o1", status: "pending", user_id: "u1", checkout_ref: null };
    await expect(confirmDodo("u1", "o1")).resolves.toEqual({ status: "pending" });
  });
  it("settles the order when Dodo reports succeeded with a payment id", async () => {
    dbState.order = { id: "o1", status: "pending", user_id: "u1", checkout_ref: "sess-1" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ payment_status: "succeeded", payment_id: "pay-42" }), { status: 200 })),
    );
    await expect(confirmDodo("u1", "o1")).resolves.toEqual({ status: "paid" });
    expect(dbState.rpcCalls).toEqual([
      { name: "settle_payment_order", args: { p_order: "o1", p_ref: "pay-42" } },
    ]);
    const [url] = (global.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://live.dodopayments.com/checkouts/sess-1");
  });
  it("throws instead of reporting paid when settlement fails", async () => {
    dbState.order = { id: "o1", status: "pending", user_id: "u1", checkout_ref: "sess-1" };
    dbState.rpcError = new Error("db down");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ payment_status: "succeeded", payment_id: "pay-42" }), { status: 200 })),
    );
    await expect(confirmDodo("u1", "o1")).rejects.toThrow("could not be activated");
  });
  it("does not settle a succeeded payment without a payment id", async () => {
    dbState.order = { id: "o1", status: "pending", user_id: "u1", checkout_ref: "sess-1" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ payment_status: "succeeded" }), { status: 200 })),
    );
    await expect(confirmDodo("u1", "o1")).resolves.toEqual({ status: "pending" });
    expect(dbState.rpcCalls).toHaveLength(0);
  });
  it.each(["failed", "cancelled"])("marks the order failed on %s", async (status) => {
    dbState.order = { id: "o1", status: "pending", user_id: "u1", checkout_ref: "sess-1" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ payment_status: status }), { status: 200 })),
    );
    await expect(confirmDodo("u1", "o1")).resolves.toEqual({ status: "failed" });
    expect(dbState.updates).toEqual([
      { table: "payment_orders", patch: { status: "failed" }, id: "o1" },
    ]);
    dbState.updates = [];
  });
  it("stays pending for other payment statuses", async () => {
    for (const status of ["processing", "pending", "refunded", ""]) {
      dbState.order = { id: "o1", status: "pending", user_id: "u1", checkout_ref: "sess-1" };
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response(JSON.stringify({ payment_status: status }), { status: 200 })),
      );
      await expect(confirmDodo("u1", "o1")).resolves.toEqual({ status: "pending" });
    }
    expect(dbState.rpcCalls).toHaveLength(0);
    expect(dbState.updates).toHaveLength(0);
  });
});
