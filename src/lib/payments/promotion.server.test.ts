import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc, from } }));
vi.mock("@/lib/keys/providerKey.server", () => ({ getProviderKey: vi.fn() }));
import { chargeDueCards, createKashierOrder, startTrial, subscriptionIntroStep } from "./kashier.server";

beforeEach(() => {
  rpc.mockReset();
  from.mockReset();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ rates: { EGP: 50 } })));
});
afterEach(() => vi.unstubAllGlobals());

const creds = { KASHIER_MERCHANT_ID: "fixture-merchant", KASHIER_PAYMENT_API_KEY: "fixture-secret" };
// Fixture FX rate 50 EGP/USD: Plus ladder $1/$2/$6 -> EGP 50/100/300;
// Pro $5/$10/$18 -> 250/500/900; Ultra $10/$20/$36 -> 500/1000/1800.
const ladderArgs = { p_step1_egp: 50, p_step2_egp: 100, p_step3_egp: 300 };

it("uses the atomic server order's ladder amount, including PostgREST array rows", async () => {
  rpc.mockImplementation(async (name: string) => ({ error: null, data: name === "read_kashier_credentials"
    ? creds
    : [{ id: "existing-first-order", amount: 50, discount_percent: 95 }] }));
  const order = await createKashierOrder("owner", "plus", "monthly", "card", "https://example.org", false, "US");
  expect(order).toMatchObject({ orderId: "existing-first-order", amount: 50, discountPercent: 95 });
  // Full price $20 -> EGP 1000 at the fixture rate; all three step
  // equivalents are passed and the RPC charges the current step only.
  expect(rpc).toHaveBeenCalledWith("create_kashier_ladder_order", expect.objectContaining({ p_user: "owner", p_full_usd: 20, p_full_egp: 1000, ...ladderArgs, p_country: "US" }));
  expect(rpc).not.toHaveBeenCalledWith("create_kashier_intro_order", expect.anything());
});
it("Egyptian Plus ladder steps are EGP equivalents of $1/$2/$6; regular price stays EGP 350", async () => {
  rpc.mockImplementation(async (name: string) => ({ error: null, data: name === "read_kashier_credentials"
    ? creds
    : [{ id: "egypt-order", amount: 100, discount_percent: 90 }] }));
  const order = await createKashierOrder("owner", "plus", "monthly", "wallet", "https://example.org", false, "EG");
  expect(order).toMatchObject({ orderId: "egypt-order", amount: 100, currency: "EGP" });
  expect(rpc).toHaveBeenCalledWith("create_kashier_ladder_order", expect.objectContaining({ p_full_usd: 20, p_full_egp: 350, ...ladderArgs, p_country: "EG" }));
});
it("yearly orders pass the full amount for every step so no discount can apply", async () => {
  rpc.mockImplementation(async (name: string) => ({ error: null, data: name === "read_kashier_credentials"
    ? creds
    : [{ id: "yearly-order", amount: 3500, discount_percent: 0 }] }));
  const order = await createKashierOrder("owner", "plus", "yearly", "card", "https://example.org", false, "EG");
  expect(order).toMatchObject({ amount: 3500, discountPercent: 0 });
  expect(rpc).toHaveBeenCalledWith("create_kashier_ladder_order", expect.objectContaining({ p_interval: "yearly", p_full_egp: 3500, p_step1_egp: 3500, p_step2_egp: 3500, p_step3_egp: 3500 }));
});
it("creates a full-price one-time gift order without a ladder subscription order", async () => {
  rpc.mockImplementation(async (name: string) => ({ error: null, data: name === "read_kashier_credentials"
    ? creds
    : { id: "gift-card" } }));
  const order = await createKashierOrder("owner", "plus", "monthly", "card", "https://example.org", true);
  expect(order).toMatchObject({ amount: 1000, discountPercent: 0, redirect: expect.stringMatching(/\/settings\/gift-cards\?order=ceyo_gift_/) });
  expect(rpc).toHaveBeenCalledWith("create_gift_card_order", expect.objectContaining({ p_user: "owner", p_amount: 1000, p_usd: 20, p_provider: "kashier", p_code: expect.stringMatching(/^CEYO-[A-Z0-9]{5}-[A-Z0-9]{5}$/) }));
  expect(rpc).not.toHaveBeenCalledWith("create_kashier_ladder_order", expect.anything());
});
it("ladder step is monthly-only and fails closed when the RPC is absent", async () => {
  for (const step of [0, 1, 2, 3]) {
    rpc.mockResolvedValue({ data: step, error: null });
    await expect(subscriptionIntroStep("owner", "monthly")).resolves.toBe(step);
  }
  await expect(subscriptionIntroStep("owner", "yearly")).resolves.toBe(0);
  rpc.mockResolvedValue({ data: null, error: { message: "function subscription_intro_step does not exist" } });
  await expect(subscriptionIntroStep("owner", "monthly")).rejects.toThrow("could not be verified");
  for (const bad of [true, 4, -1, "1", null]) {
    rpc.mockResolvedValue({ data: bad, error: null });
    await expect(subscriptionIntroStep("owner", "monthly")).rejects.toThrow("could not be verified");
  }
});
it("startTrial always rejects and never calls an RPC (trial cancelled Dec 23, 2026)", async () => {
  await expect(startTrial("owner")).rejects.toThrow("free trial is no longer available");
  expect(rpc).not.toHaveBeenCalled();
});
it("saved-card renewals go through the ladder RPC so the next step is charged", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => String(url).includes("fep.kashier.io")
    ? Response.json({ status: "SUCCESS", response: { status: "CAPTURED", transactionId: "txn-1" } })
    : Response.json({ rates: { EGP: 50 } })));
  // Last paid order was an Egypt step-1 order: renewal keeps Egypt full
  // price (EGP 350 from month four) and passes all step equivalents.
  const chain: any = {};
  for (const m of ["select", "eq", "order", "limit"]) chain[m] = vi.fn(() => chain);
  chain.maybeSingle = vi.fn(async () => ({ data: { amount: 50, discount_percent: 95, billing_country: "EG" } }));
  from.mockReturnValue(chain);
  rpc.mockImplementation(async (name: string) => {
    if (name === "read_kashier_credentials") return { error: null, data: creds };
    if (name === "claim_due_card_charges") return { error: null, data: [{ user_id: "owner", tier: "plus", interval: "monthly", card_token: "tok", card_agreement_id: null }] };
    if (name === "create_kashier_ladder_order") return { error: null, data: [{ id: "renew-order", amount: 100, discount_percent: 90 }] };
    if (name === "settle_payment_order") return { error: null, data: true };
    return { error: null, data: null };
  });
  await expect(chargeDueCards("https://example.org")).resolves.toEqual([{ user: "owner", ok: true }]);
  expect(rpc).toHaveBeenCalledWith("create_kashier_ladder_order", expect.objectContaining({
    p_user: "owner", p_method: "card_renewal", p_full_usd: 20, p_full_egp: 350, ...ladderArgs, p_country: "EG",
  }));
  expect(rpc).toHaveBeenCalledWith("finish_card_charge", expect.objectContaining({ p_user: "owner", p_ok: true }));
});

it("Pro and Ultra orders pass their own tier's ladder step equivalents, never Plus prices", async () => {
  rpc.mockImplementation(async (name: string) => ({ error: null, data: name === "read_kashier_credentials"
    ? creds
    : [{ id: "tier-order", amount: 250, discount_percent: 92 }] }));
  await createKashierOrder("owner", "pro", "monthly", "card", "https://example.org", false, "EG");
  expect(rpc).toHaveBeenCalledWith("create_kashier_ladder_order", expect.objectContaining({
    p_tier: "pro", p_full_usd: 60, p_full_egp: 1050, p_step1_egp: 250, p_step2_egp: 500, p_step3_egp: 900, p_country: "EG",
  }));
  rpc.mockClear();
  rpc.mockImplementation(async (name: string) => ({ error: null, data: name === "read_kashier_credentials"
    ? creds
    : [{ id: "tier-order", amount: 500, discount_percent: 92 }] }));
  await createKashierOrder("owner", "ultra", "monthly", "card", "https://example.org", false, "EG");
  expect(rpc).toHaveBeenCalledWith("create_kashier_ladder_order", expect.objectContaining({
    p_tier: "ultra", p_full_usd: 120, p_full_egp: 2100, p_step1_egp: 500, p_step2_egp: 1000, p_step3_egp: 1800, p_country: "EG",
  }));
});
