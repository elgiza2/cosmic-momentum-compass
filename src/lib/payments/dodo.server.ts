/** Server-only Dodo Payments: hosted checkout for non-Egypt web users, confirmed by asking Dodo directly. PAUSED: /api/billing refuses the dodo action while DODO_ENABLED=false (regions.ts); this code alone does not make international payment available. */
import { poolSecret } from "@/lib/keys/secrets.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { priceOf, type BillingInterval, type Tier } from "./plans";
import { DODO_PRODUCTS } from "./regions";
import { PaymentsUnavailable, trackPaymentCompleted } from "./kashier.server";
import { runtimeCredential } from "@/lib/ceyo/runtimeCredentials.server";

const db = () => supabaseAdmin as any;
const base = () => ((process.env.DODO_MODE || "live") === "test" ? "https://test.dodopayments.com" : "https://live.dodopayments.com");

async function dodo(path: string, init: RequestInit = {}) {
  // Primary home is the Supabase Vault; the environment variable is only a fallback.
  const key = (await poolSecret("DODO_PAYMENTS_API_KEY")) || (await runtimeCredential("CEYO_DODO_PAYMENTS_API_KEY").catch(() => null));
  if (!key) throw new PaymentsUnavailable("Dodo is not configured");
  const r = await fetch(`${base()}${path}`, { ...init, headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { message?: string }).message || `Dodo error ${r.status}`);
  return j as Record<string, unknown>;
}

export async function createDodoCheckout(userId: string, email: string, tier: string, interval: string, country: string, origin: string) {
  const usd = priceOf(tier, interval);
  const product = DODO_PRODUCTS[`${tier as Tier}_${interval as BillingInterval}`];
  if (usd === null || !product) throw new Error("This plan is not available");
  const orderId = `ceyo_${crypto.randomUUID().replace(/-/g, "")}`;
  const { error } = await db().from("payment_orders").insert({ id: orderId, user_id: userId, tier, interval, amount: usd, currency: "USD", usd_amount: usd, provider: "dodo", method: "dodo" });
  if (error) throw new Error(error.message);
  let session: Record<string, unknown>;
  try {
    session = await dodo("/checkouts", { method: "POST", body: JSON.stringify({
      product_cart: [{ product_id: product, quantity: 1 }],
      customer: email ? { email } : undefined,
      billing_address: /^[A-Z]{2}$/.test(country) ? { country } : undefined,
      metadata: { order_id: orderId, user_id: userId },
      return_url: `${origin}/settings/plans?order=${orderId}`,
    }) });
    if (typeof session.session_id !== "string" || !session.session_id || typeof session.checkout_url !== "string" || !session.checkout_url) {
      throw new Error("Dodo checkout could not start");
    }
  } catch (e) {
    await db().from("payment_orders").update({ status: "failed" }).eq("id", orderId).eq("status", "pending");
    throw e;
  }
  const linked = await db().from("payment_orders").update({ checkout_ref: session.session_id }).eq("id", orderId);
  if (linked.error) throw new Error("Dodo checkout could not be linked to your order");
  return { orderId, url: String(session.checkout_url), amount: usd, currency: "USD" };
}

/** Poll Dodo for the session's payment; only a succeeded payment from Dodo itself settles the order. */
export async function confirmDodo(userId: string, orderId: string) {
  const { data: o } = await db().from("payment_orders").select("id,status,user_id,checkout_ref,amount,currency,tier,interval,purpose").eq("id", orderId).maybeSingle();
  if (!o || o.user_id !== userId) throw new Error("Order not found");
  if (o.status !== "pending" || !o.checkout_ref) return { status: o.status };
  const s = await dodo(`/checkouts/${encodeURIComponent(o.checkout_ref)}`);
  const st = String(s.payment_status ?? "");
  if (st === "succeeded" && s.payment_id) {
    // Amount/currency pin (Part B audit): a succeeded session for a
    // different amount (stale/cheaper Dodo product, coupon, catalogue
    // drift) must not settle the server-priced order. Fields are checked
    // when Dodo returns them; a mismatch keeps the order pending for
    // review instead of marking it failed (money may have moved).
    const paidCents = s.total_amount === undefined || s.total_amount === null ? null : Number(s.total_amount);
    const paidCurrency = typeof s.currency === "string" && s.currency ? s.currency.toUpperCase() : null;
    if (
      (paidCents !== null && (!Number.isFinite(paidCents) || Math.round(paidCents) !== Math.round(Number(o.amount) * 100))) ||
      (paidCurrency !== null && paidCurrency !== String(o.currency ?? "USD").toUpperCase())
    ) {
      return { status: "pending" };
    }
    const settled = await db().rpc("settle_payment_order", { p_order: orderId, p_ref: String(s.payment_id) });
    if (settled.error) throw new Error("Payment received but could not be activated yet. Please retry in a moment.");
    // Same settle-transition measurement as Kashier/Play (Mixpanel +
    // consent-gated Meta CAPI Purchase, event_id = order id, value from
    // the order row). Dodo previously settled with NO server event, so
    // re-enabling it would have made every Purchase browser-only again.
    if (settled.data === true) trackPaymentCompleted({ id: o.id, user_id: o.user_id, tier: o.tier, interval: o.interval, amount: o.amount, currency: o.currency, purpose: o.purpose }, "dodo");
    return { status: "paid" };
  }
  if (st === "failed" || st === "cancelled") {
    await db().from("payment_orders").update({ status: "failed" }).eq("id", orderId).eq("status", "pending");
    return { status: "failed" };
  }
  return { status: "pending" };
}
