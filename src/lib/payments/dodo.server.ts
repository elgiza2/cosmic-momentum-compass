/** Server-only Dodo Payments: hosted checkout for non-Arab web users (owner Dec 29, 2026: Kashier for the Arab world, Dodo for the rest), confirmed by asking Dodo directly. */
import { poolSecret } from "@/lib/keys/secrets.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { introStepUsd, priceOf, type BillingInterval, type Tier } from "./plans";
import { DODO_PRODUCTS } from "./regions";
import { PaymentsUnavailable, trackPaymentCompleted } from "./kashier.server";
import { runtimeCredential } from "@/lib/ceyo/runtimeCredentials.server";
import { notifyCeyoWebhook } from "@/lib/webhooks/svix.server";
import { cancellationAction, classifyDodoLifecycle, decideDodoRenewal, isRenewalPayment, refundDowngrades, renewalOrderId } from "./dodoWebhookLogic";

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

export async function createDodoCheckout(userId: string, email: string, tier: string, interval: string, country: string, origin: string, introStep: 0 | 1 | 2 | 3 = 0) {
  const fullUsd = priceOf(tier, interval);
  const product = DODO_PRODUCTS[`${tier as Tier}_${interval as BillingInterval}`];
  if (fullUsd === null || !product) throw new Error("This plan is not available for your country yet. Please contact hello@ceyo.si.");
  // Intro ladder first paid month (Plus $1): a one-cycle flat discount
  // created server-side so Dodo charges exactly the step price. Later
  // ladder steps need renewal handling; never silently charge full price
  // under ladder copy — the order amount below is the step price and
  // confirmDodo pins the paid total to it.
  const stepUsd = interval === "monthly" ? introStepUsd(introStep, tier) : null;
  const usd = stepUsd ?? fullUsd;
  const orderId = `ceyo_${crypto.randomUUID().replace(/-/g, "")}`;
  const { error } = await db().from("payment_orders").insert({ id: orderId, user_id: userId, tier, interval, amount: usd, currency: "USD", usd_amount: usd, provider: "dodo", method: "dodo" });
  if (error) throw new Error(error.message);
  let session: Record<string, unknown>;
  try {
    let discountCodes: string[] | undefined;
    if (stepUsd !== null && stepUsd < fullUsd) {
      const discount = await dodo("/discounts", { method: "POST", body: JSON.stringify({
        type: "flat",
        amount: Math.round((fullUsd - stepUsd) * 100),
        currency: "USD",
        currency_options: [{ currency: "USD", is_default: true, max_amount_possible: Math.round((fullUsd - stepUsd) * 100) }], restricted_to: [product],
        subscription_cycles: 1,
        usage_limit: 1,
        customer_eligibility: "any",
      }) });
      if (typeof discount.code !== "string" || !discount.code) throw new Error("Intro offer could not be applied");
      discountCodes = [discount.code];
    }
    session = await dodo("/checkouts", { method: "POST", body: JSON.stringify({
      product_cart: [{ product_id: product, quantity: 1 }],
      ...(discountCodes ? { discount_codes: discountCodes, feature_flags: { allow_discount_code: false } } : {}),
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
  return { orderId, url: String(session.checkout_url) };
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
    // drift) must not settle the server-priced order. Fields are mandatory; a mismatch keeps the order pending for
    // review instead of marking it failed (money may have moved).
    const paidCents = s.total_amount === undefined || s.total_amount === null ? null : Number(s.total_amount);
    const paidCurrency = typeof s.currency === "string" && s.currency ? s.currency.toUpperCase() : null;
    if (
      paidCents === null || paidCurrency === null ||
      !Number.isFinite(paidCents) || Math.round(paidCents) !== Math.round(Number(o.amount) * 100) ||
      paidCurrency !== String(o.currency ?? "USD").toUpperCase()
    ) {
      return { status: "pending" };
    }
    const settled = await db().rpc("settle_payment_order", { p_order: orderId, p_ref: String(s.payment_id) });
    if (settled.error) throw new Error("Payment received but could not be activated yet. Please retry in a moment.");
    // Same settle-transition measurement as Kashier/Play (Mixpanel +
    // consent-gated Meta CAPI Purchase, event_id = order id, value from
    // the order row). Dodo previously settled with NO server event, so
    // re-enabling it would have made every Purchase browser-only again.
    if (settled.data === true) { trackPaymentCompleted({ id: o.id, user_id: o.user_id, tier: o.tier, interval: o.interval, amount: o.amount, currency: o.currency, purpose: o.purpose }, "dodo"); notifyCeyoWebhook(o.user_id, "subscription.activated", { plan: o.tier, interval: o.interval, provider: "dodo" }, `sub_${o.id}`); }
    return { status: "paid" };
  }
  if (st === "failed" || st === "cancelled") {
    await db().from("payment_orders").update({ status: "failed" }).eq("id", orderId).eq("status", "pending");
    return { status: "failed" };
  }
  return { status: "pending" };
}

/** Dodo webhook (Standard Webhooks): HMAC-SHA256 over
 * "{webhook-id}.{webhook-timestamp}.{raw body}" with the base64-decoded
 * secret after the whsec_ prefix. Secret lives in Supabase
 * provider_api_keys (provider "dodo_webhook_secret") / Vault, never env
 * in the repo. Settlement re-asks Dodo via confirmDodo, so a forged or
 * replayed event can never activate a plan by itself. */
export async function verifyDodoWebhook(raw: string, headers: Headers, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): Promise<boolean> {
  const id = headers.get("webhook-id") || headers.get("svix-id") || "";
  const ts = headers.get("webhook-timestamp") || headers.get("svix-timestamp") || "";
  const sigHeader = headers.get("webhook-signature") || headers.get("svix-signature") || "";
  if (!id || !/^\d+$/.test(ts) || !sigHeader || !secret) return false;
  if (Math.abs(nowSeconds - Number(ts)) > 300) return false;
  const keyB64 = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  let keyBytes: Uint8Array;
  try { keyBytes = Uint8Array.from(atob(keyB64), (c) => c.charCodeAt(0)); } catch { return false; }
  const key = await crypto.subtle.importKey("raw", keyBytes as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${ts}.${raw}`));
  const expected = btoa(String.fromCharCode(...new Uint8Array(sig)));
  return sigHeader.split(/\s+/).some((part) => {
    const [version, value] = part.split(",");
    if (version !== "v1" || !value || value.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < value.length; i++) diff |= value.charCodeAt(i) ^ expected.charCodeAt(i);
    return diff === 0;
  });
}

/** Full Dodo lifecycle (owner-approved Dec 30, 2026): initial success
 * settles via confirmDodo (Dodo itself is re-asked, amount pinned);
 * renewal extends through a deterministic renewal order so replays
 * extend once; refund/chargeback is terminal and downgrades unless a
 * newer paid order covers the user; cancellation keeps the paid
 * period; a failed payment is past_due grace. Every delivery is
 * claimed first in payment_events on the webhook-id (unique index in
 * docs/sql/20261230-dodo-webhook-lifecycle.sql); a processing failure
 * releases the claim and returns 500 so Dodo retries. */
export async function handleDodoWebhook(raw: string, headers: Headers): Promise<{ ok: boolean; status: number }> {
  const { poolSecret } = await import("@/lib/keys/secrets.server");
  const secret = (await poolSecret("DODO_PAYMENTS_WEBHOOK_KEY")) || (await poolSecret("DODO_WEBHOOK_SECRET"));
  if (!secret) return { ok: false, status: 503 };
  if (!(await verifyDodoWebhook(raw, headers, secret))) return { ok: false, status: 401 };
  let event: { type?: string; data?: Record<string, any> };
  try { event = JSON.parse(raw); } catch { return { ok: false, status: 400 }; }
  const webhookId = headers.get("webhook-id") || headers.get("svix-id") || "";
  const type = String(event.type ?? "");
  const data = event.data ?? {};
  const orderId = typeof data.metadata?.order_id === "string" ? data.metadata.order_id : "";
  const kind = classifyDodoLifecycle(type);

  const claim = await db().from("payment_events").insert({
    provider: "dodo",
    provider_event_id: `dodo_${webhookId}`,
    event_type: type,
    order_id: orderId || null,
    raw: event,
  });
  if (claim.error) {
    if (claim.error.code === "23505") return { ok: true, status: 200 };
    const { data: seen } = await db().from("payment_events").select("id").eq("provider_event_id", `dodo_${webhookId}`).maybeSingle();
    if (seen) return { ok: true, status: 200 };
    console.error("dodo webhook: claim failed", claim.error.message);
    return { ok: false, status: 500 };
  }

  try {
    const { data: order } = orderId
      ? await db().from("payment_orders").select("id,user_id,tier,interval,amount,currency,status,provider_ref,created_at").eq("id", orderId).maybeSingle()
      : { data: null };
    if (!order) {
      if (orderId) console.error("dodo webhook: unknown order, no grant", orderId, type);
      return { ok: true, status: 200 };
    }
    const userId = String(order.user_id);
    const paymentId = String(data.payment_id ?? "");

    if (kind === "initial_success" && !isRenewalPayment(order.status, order.provider_ref, paymentId)) {
      if (String(order.status).toLowerCase() !== "refunded") await confirmDodo(userId, orderId);
    } else if (kind === "renewal_success" || (kind === "initial_success" && isRenewalPayment(order.status, order.provider_ref, paymentId))) {
      const decision = decideDodoRenewal({
        tier: String(order.tier), interval: String(order.interval), orderCurrency: order.currency,
        eventAmountCents: data.total_amount === undefined || data.total_amount === null ? null : Number(data.total_amount),
        eventCurrency: data.currency ? String(data.currency) : null,
      });
      if (!decision.extend) {
        // Money may have moved at a non-plan amount: grant nothing,
        // keep the claim, surface for review instead of extending.
        console.error("dodo webhook: renewal refused", "reason" in decision ? decision.reason : "unknown", orderId, type);
      } else if (!paymentId) {
        console.error("dodo webhook: renewal refused", "missing_payment_id", orderId, type);
      } else {
        const rid = renewalOrderId(paymentId);
        const ins = await db().from("payment_orders").insert({
          id: rid, user_id: userId, tier: order.tier, interval: order.interval,
          amount: decision.amountUsd, currency: "USD", usd_amount: decision.amountUsd,
          provider: "dodo", method: "dodo_renewal",
        });
        if (ins.error && ins.error.code !== "23505") throw new Error(ins.error.message);
        const settled = await db().rpc("settle_payment_order", { p_order: rid, p_ref: paymentId });
        if (settled.error) throw new Error(settled.error.message);
        if (settled.data === true) { trackPaymentCompleted({ id: rid, user_id: userId, tier: order.tier, interval: order.interval, amount: decision.amountUsd, currency: "USD", purpose: "subscription" }, "dodo"); notifyCeyoWebhook(userId, "subscription.renewed", { plan: order.tier, interval: order.interval, provider: "dodo" }, `sub_${rid}`); }
      }
    } else if (kind === "refund") {
      await db().from("payment_orders").update({ status: "refunded" }).eq("id", orderId).in("status", ["paid", "pending", "failed"]);
      const { data: newer } = await db().from("payment_orders").select("id")
        .eq("user_id", userId).eq("status", "paid").neq("id", orderId)
        .gt("created_at", String(order.created_at ?? "1970-01-01")).limit(1);
      if (refundDowngrades(!!newer?.length)) await downgradeDodoUser(userId);
    } else if (kind === "payment_failed") {
      // past_due grace until the paid period ends; entitlement reads
      // current_period_end, so the plan is not cut on a decline. The
      // status column is best-effort until the lifecycle SQL is live.
      const r = await db().from("subscriptions").update({ status: "past_due" }).eq("user_id", userId);
      if (r.error) console.error("dodo webhook: past_due status not stored", r.error.message);
      notifyCeyoWebhook(userId, "payment.failed", { provider: "dodo" }, `payfail_${webhookId}`);
    } else if (kind === "subscription_dead") {
      const { data: sub } = await db().from("subscriptions").select("current_period_end").eq("user_id", userId).maybeSingle();
      if (cancellationAction(data.next_billing_date ?? null, sub?.current_period_end ?? null, Date.now()) === "keep_until_period_end") {
        const r = await db().from("subscriptions").update({ cancel_at_period_end: true, cancelled_at: new Date().toISOString() }).eq("user_id", userId);
        if (r.error) console.error("dodo webhook: cancel flag not stored", r.error.message);
        notifyCeyoWebhook(userId, "subscription.cancelled", { provider: "dodo", effective: "period_end" }, `subcancel_${webhookId}`);
      } else {
        await downgradeDodoUser(userId);
        notifyCeyoWebhook(userId, "subscription.cancelled", { provider: "dodo", effective: "immediate" }, `subcancel_${webhookId}`);
      }
    }
    // neutral events grant and revoke nothing.
  } catch (err) {
    await db().from("payment_events").delete().eq("provider_event_id", `dodo_${webhookId}`);
    console.error("dodo webhook: processing failed", err);
    return { ok: false, status: 500 };
  }
  return { ok: true, status: 200 };
}

/** End entitlement now: period end to now (entitlement reads it) and
 * profiles.plan back to free; status/auto_renew best-effort. */
async function downgradeDodoUser(userId: string) {
  await db().from("subscriptions").update({ current_period_end: new Date().toISOString() }).eq("user_id", userId);
  const r = await db().from("subscriptions").update({ status: "cancelled", auto_renew: false, cancel_at_period_end: false }).eq("user_id", userId);
  if (r.error) console.error("dodo webhook: cancelled status not stored", r.error.message);
  await db().from("profiles").update({ plan: "free" }).eq("id", userId);
}
