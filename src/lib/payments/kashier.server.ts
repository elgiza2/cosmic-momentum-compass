/** Server-only Kashier: server-priced hosted checkout + signed webhook verification. */
import { newGiftCode } from "./giftCode";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getProviderKey } from "@/lib/keys/providerKey.server";
import { egyptPriceOf, kashierOrderAmounts, priceOf, type IntroStep } from "./plans";
import { OBS_EVENTS } from "@/lib/observability/events";
import { captureServerError, trackServerEvent } from "@/lib/observability/server.server";

/** Server-truth payment event, fired only when settle_payment_order
 * actually transitioned the order (returns true) — webhook replays and
 * reconcile polls can never double-count a payment. Metadata only. */
export function trackPaymentCompleted(order: { id: string; user_id?: string; tier?: string; interval?: string; amount?: unknown; currency?: string; purpose?: string }, provider: string) {
  void trackServerEvent(OBS_EVENTS.paymentCompleted, order.user_id, {
    provider, tier: order.tier, interval: order.interval,
    amount: Number(order.amount) || undefined, currency: order.currency,
    gift: order.purpose === "gift",
  }, fetch, `payment:${order.id}`);

  // Meta CAPI copy of Purchase (audit 5/8): same event_id as the browser
  // pixel (the order id), real settled amount/currency from the order
  // row (never the client quote), fired only on the settle transition
  // above — webhook replays/refresh cannot duplicate. Consent-gated:
  // the stored attribution record only exists after tracking consent
  // (DNT included), so a buyer who never consented sends nothing to
  // Meta from the server either — the old code sent their hashed email
  // regardless, bypassing the banner. No-op until
  // META_CAPI_ACCESS_TOKEN is set in server env; real failures (bad
  // token, Meta rejection, missing value) raise a throttled ops alert
  // with no PII so ad measurement cannot break silently.
  void (async () => {
    try {
      const { sendMetaCapiEvent, metaIdsFromAttribution } = await import("@/lib/analytics/metaCapi.server");
      let ids = metaIdsFromAttribution(null);
      try {
        const { data } = await (supabaseAdmin as any).from("payment_orders").select("attribution").eq("id", order.id).maybeSingle();
        ids = metaIdsFromAttribution(data?.attribution);
      } catch { /* attribution column may not be applied yet */ }
      if (!ids.consent && order.user_id) {
        // Renewals/Play orders carry no checkout attribution; fall back
        // to the consent record captured at signup, if any.
        try {
          const { data } = await (supabaseAdmin as any).from("profiles").select("attribution").eq("id", order.user_id).maybeSingle();
          ids = metaIdsFromAttribution(data?.attribution);
        } catch { /* profiles.attribution may not be applied yet */ }
      }
      if (!ids.consent) {
        console.info(`[meta-capi] Purchase ${order.id} skipped: no tracking consent on record`);
        return;
      }
      let email: string | null = null;
      if (order.user_id) {
        try {
          const { data } = await (supabaseAdmin as any).auth.admin.getUserById(order.user_id);
          email = data?.user?.email ?? null;
        } catch { /* hashed-email match is best-effort */ }
      }
      const result = await sendMetaCapiEvent({
        eventName: "Purchase",
        eventId: order.id,
        value: Number(order.amount) || undefined,
        currency: order.currency,
        contentName: order.tier ? `Ceyo ${order.tier}` : undefined,
        contentId: order.tier ? `${order.tier}-${order.interval ?? "monthly"}` : undefined,
        email,
        externalId: order.user_id ?? null,
        fbclid: ids.fbclid,
        fbclidAt: ids.fbclidAt,
        fbp: ids.fbp,
        fbc: ids.fbc,
        eventSourceUrl: "https://web.ceyo.si/settings/plans",
      });
      if (!result.sent && result.reason !== "not_configured") {
        const { opsAlert } = await import("@/lib/observability/alert.server");
        opsAlert("meta-capi", `Purchase CAPI failed (${result.reason ?? "unknown"}) for order ${order.id} via ${provider}; check META_CAPI_ACCESS_TOKEN / Events Manager`);
      }
    } catch { /* CAPI must never break settlement */ }
  })();}

/** Current intro-ladder step (1=$1, 2=$2, 3=$6; 0 = regular price),
 * decided in the database from prior paid monthly subscription orders.
 * Fails closed: if the ladder SQL
 * (docs/sql/20261223-intro-ladder-1-2-6.sql) is not applied yet,
 * checkout stops with PaymentsUnavailable instead of silently charging
 * the old $1-only or full price under ladder copy. Yearly never gets a
 * step and needs no RPC. */
export async function subscriptionIntroStep(userId: string, interval: string): Promise<0 | IntroStep> {
  if (interval !== "monthly") return 0;
  const { data, error } = await db().rpc("subscription_intro_step", { p_user: userId, p_interval: interval });
  if (error || (data !== 0 && data !== 1 && data !== 2 && data !== 3)) throw new PaymentsUnavailable("Subscription offer could not be verified");
  return data;
}

/** The 7-day free Plus trial was cancelled by the owner on Dec 23, 2026:
 * no new trial can ever start. Kept as an always-rejecting export so any
 * stale caller fails loudly instead of granting Plus; the billing
 * start_trial action rejects without calling this or any RPC. */
export async function startTrial(_userId: string): Promise<never> {
  throw new Error("The free trial is no longer available. Your first three paid months are $1, $2 and $6.");
}

/** Cancel a legacy free trial that is still active (started before the
 * Dec 23, 2026 cancellation); the account returns to free. No charge is
 * possible: no card exists. */
export async function cancelTrial(userId: string) {
  const { data, error } = await db().rpc("cancel_my_trial", { p_user: userId });
  if (error) throw new Error(error.message || "The free trial could not be cancelled");
  if (data === false) throw new Error("No active free trial to cancel");
  return { ok: true as const, plan: "free" as const };
}

export class PaymentsUnavailable extends Error {}
const db = () => supabaseAdmin as any;

async function hmacHex(secret: string, message: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function keys() {
  const { data, error } = await supabaseAdmin.rpc("read_kashier_credentials");
  if (error) throw new PaymentsUnavailable("Kashier credential storage is unavailable");
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const merchantId = typeof data.KASHIER_MERCHANT_ID === "string" ? data.KASHIER_MERCHANT_ID.trim() : "";
    const apiKey = typeof data.KASHIER_PAYMENT_API_KEY === "string" ? data.KASHIER_PAYMENT_API_KEY.trim() : "";
    if (merchantId && apiKey) return { merchantId, apiKey };
  }
  if (data && typeof data === "object" && !Array.isArray(data) && Object.keys(data).length) throw new PaymentsUnavailable("Kashier Vault configuration is incomplete");
  const [merchantId, apiKey] = await Promise.all([getProviderKey("kashier_merchant_id"), getProviderKey("kashier_api_key")]);
  if (!merchantId?.trim() || !apiKey?.trim()) throw new PaymentsUnavailable("Kashier is not configured");
  return { merchantId: merchantId.trim(), apiKey: apiKey.trim() };
}

const FEP = "https://fep.kashier.io/v3/orders/";

/** A rate outside this band is a broken feed/env value, never a price to charge. */
const saneEgpRate = (rate: number) => Number.isFinite(rate) && rate > 10 && rate < 10_000;
const fallbackEgpRate = () => {
  const rate = Number(process.env.KASHIER_FALLBACK_EGP_RATE || 50);
  return saneEgpRate(rate) ? rate : 50;
};

/** Live USD->EGP rate (rounded up to whole pounds); falls back to a fixed rate if the feed is down. */
export async function usdToEgp(usd: number) {
  if (!Number.isFinite(usd) || usd < 0) throw new Error("Invalid amount");
  let rate = fallbackEgpRate();
  try {
    const r = await fetch("https://open.er-api.com/v6/latest/USD", { signal: AbortSignal.timeout(4000) });
    const j = (await r.json()) as { rates?: Record<string, number> };
    if (j.rates?.EGP && saneEgpRate(j.rates.EGP)) rate = j.rates.EGP;
  } catch { /* keep fallback */ }
  return Math.ceil(usd * rate);
}

// B4: the quote endpoint fires up to 6 times per plans page (3 tiers x 2
// intervals). Share one FX fetch across concurrent quotes and reuse the rate
// for 5 minutes. Display only — order/charge paths keep the live fetch
// above, so settlement pricing is unchanged.
const egpRateCache: { rate: number; at: number; pending: Promise<number> | null } = { rate: 0, at: 0, pending: null };
/** Server EGP/USD rate (cached 5 min, sane-band checked, fixed fallback). */
export async function egpRateCached(): Promise<number> {
  if (egpRateCache.rate > 10 && Date.now() - egpRateCache.at < 5 * 60_000) return egpRateCache.rate;
  if (!egpRateCache.pending) {
    egpRateCache.pending = (async () => {
      let rate = fallbackEgpRate();
      try {
        const r = await fetch("https://open.er-api.com/v6/latest/USD", { signal: AbortSignal.timeout(4000) });
        const j = (await r.json()) as { rates?: Record<string, number> };
        if (j.rates?.EGP && saneEgpRate(j.rates.EGP)) rate = j.rates.EGP;
      } catch { /* keep fallback */ }
      egpRateCache.rate = rate; egpRateCache.at = Date.now(); egpRateCache.pending = null;
      return rate;
    })();
  }
  return egpRateCache.pending;
}
export async function usdToEgpCached(usd: number) { return Math.ceil(usd * (await egpRateCached())); }

/** Deterministic order id for one checkout attempt (audit Dec 24, 2026):
 * a retry after a network drop during order creation derives the same
 * id, hits the payment_orders primary key, and returns the existing
 * pending order instead of creating a duplicate. No schema change. */
async function idempotentOrderId(userId: string, gift: boolean, idempotencyKey: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${userId}:${idempotencyKey}`));
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  return `ceyo_${gift ? "gift_" : ""}${hex.slice(0, 32)}`;
}

/** Create a pending EGP order priced on the server and sign it for Kashier's Direct API. */
/** The total the checkout sheet displayed (from the server quote). Guard
 * only: it never prices the order, it makes the server refuse a charge
 * whose resolved amount differs from the displayed total. */
export type ExpectedTotal = { amount: number; currency: string };
export class PriceChanged extends Error {}

export async function createKashierOrder(userId: string, tier: string, interval: string, method: "card" | "wallet", origin: string, gift = false, country = "", idempotencyKey = "", expected?: ExpectedTotal) {
  const usd = priceOf(tier, interval);
  if (usd === null) throw new Error("This plan is not available");
  // Country is the server IP country from /api/billing, never client
  // input. Unknown country fails closed: the old "" default silently
  // FX-converted the USD catalogue into an EGP charge (an Egyptian buyer
  // was quoted EGP 1,078/3,234/6,468 instead of 350/1,050/2,100).
  const billingCountry = country.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(billingCountry) || billingCountry === "XX") {
    throw new PaymentsUnavailable("Pricing country could not be determined");
  }
  const { merchantId, apiKey } = await keys();
  // Same resolver as the quote (plans.ts): Egypt regular = fixed EGP
  // 350/1,050/2,100 (yearly 3,500/10,500/21,000), intro steps = EGP
  // equivalent of $1/$2/$6 at the server rate, non-Egypt Kashier = USD
  // catalogue converted to EGP while Dodo is paused. The RPC re-decides
  // the step atomically and charges only the current step; yearly/gift
  // pass the full amount for every step so no discount can apply. The
  // rate is fetched only when an amount actually needs it (Egypt
  // yearly/gift/regular never touches FX).
  const needsRate = (interval === "monthly" && !gift) || billingCountry !== "EG";
  const amounts = kashierOrderAmounts({
    country: billingCountry, tier, interval, gift,
    egpPerUsd: needsRate ? await egpRateCached() : null,
  });
  if (!amounts) throw new PaymentsUnavailable("Price could not be determined");
  const fullAmount = amounts.fullAmount;
  const [step1Egp, step2Egp, step3Egp] = amounts.stepEgp;
  const currency = "EGP";
  const requestedOrderId = /^[0-9a-f]{32}$/.test(idempotencyKey)
    ? await idempotentOrderId(userId, gift, idempotencyKey)
    : `ceyo_${gift ? "gift_" : ""}${crypto.randomUUID().replace(/-/g, "")}`;
  const { data: orderData, error } = gift
    ? await db().rpc("create_gift_card_order", { p_user: userId, p_order: requestedOrderId, p_code: newGiftCode(), p_tier: tier, p_interval: interval, p_amount: fullAmount, p_currency: currency, p_usd: usd, p_provider: "kashier", p_method: method }).then((result: { data: unknown; error: { message: string } | null }) => ({ ...result, data: result.data ? { id: requestedOrderId, amount: fullAmount, discount_percent: 0 } : null }))
    : await db().rpc("create_kashier_ladder_order", { p_user: userId, p_order: requestedOrderId, p_tier: tier, p_interval: interval, p_full_usd: usd, p_full_egp: fullAmount, p_step1_egp: step1Egp, p_step2_egp: step2Egp, p_step3_egp: step3Egp, p_method: method, p_country: billingCountry });
  if (error) {
    // Same attempt retried (network drop / double submit): the order
    // already exists under the deterministic id. Return it when it is
    // still pending or already paid; a failed attempt falls through to
    // a fresh order below so a declined card can be retried.
    const { data: existing } = await db().from("payment_orders")
      .select("id,amount,discount_percent,status,user_id,tier,interval,method,purpose")
      .eq("id", requestedOrderId).maybeSingle();
    if (existing && existing.user_id === userId && existing.status !== "failed") {
      const amount = Number(existing.amount);
      const hash = await hmacHex(apiKey, `/?payment=${merchantId}.${existing.id}.${amount}.${currency}`);
      return {
        orderId: String(existing.id), merchantId, amount, currency, hash,
        discountPercent: existing.discount_percent, endpoint: FEP, existing: true as const,
        webhookUrl: `${origin}/api/public/kashier-webhook`,
        redirect: `${origin}${gift ? "/settings/gift-cards" : "/settings/plans"}?order=${existing.id}`,
      };
    }
    if (existing && existing.user_id === userId && existing.status === "failed") {
      return createKashierOrder(userId, tier, interval, method, origin, gift, country, "", expected);
    }
    throw new Error(error.message);
  }
  const order = Array.isArray(orderData) ? orderData[0] : orderData;
  if (!order) throw new Error("Order could not be created");
  const orderId = String(order.id), amount = Number(order.amount);
  // Displayed-total guard (fresh orders only; an idempotent retry returns
  // the existing order above, whose amount the wallet sheet re-checks
  // before telling the user to approve). The FX rate or the ladder step
  // can move between quote and order — never charge the new total
  // silently: fail this unpaid order and let the sheet re-quote.
  if (expected && (amount !== expected.amount || currency !== expected.currency)) {
    await db().from("payment_orders").update({ status: "failed" }).eq("id", orderId).eq("status", "pending");
    throw new PriceChanged("Price changed since this total was shown. This attempt was not charged.");
  }
  // Server-truth checkout start: a real pending order now exists. The
  // deterministic insert id dedupes a reused pending order.
  void trackServerEvent(OBS_EVENTS.checkoutOrderCreated, userId, {
    provider: "kashier", tier, interval, method, gift, amount, currency,
    country: billingCountry,
  }, fetch, `checkout:${orderId}`);
  const hash = await hmacHex(apiKey, `/?payment=${merchantId}.${orderId}.${amount}.${currency}`);
  return {
    orderId, merchantId, amount, currency, hash, discountPercent: order.discount_percent, endpoint: FEP,
    webhookUrl: `${origin}/api/public/kashier-webhook`,
    redirect: `${origin}${gift ? "/settings/gift-cards" : "/settings/plans"}?order=${orderId}`,
  };
}

/** The saved-card reference Kashier returns with a payment made with card.save. */
export function savedCardFrom(data: Record<string, unknown>) {
  const any = data as Record<string, any>;
  const pick = (...values: unknown[]) => values.map((v) => String(v ?? "").trim()).find(Boolean) ?? "";
  return {
    token: pick(any.cardDataToken, any.cardToken, any.card?.cardToken, any.response?.paymentMethod?.card?.cardToken),
    agreement: pick(any.cardAgreementId, any.agreementId, any.agreement?.id),
    masked: pick(any.maskedCard, any.card?.number, any.response?.paymentMethod?.card?.number),
  };
}

async function fep(url: string, method: string, hash: string | null, body: unknown) {
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
  if (hash) headers["Kashier-Hash"] = hash;
  const r = await fetch(url, { method, headers, body: JSON.stringify(body) });
  return (await r.json().catch(() => ({}))) as { status?: string; message?: string; messages?: { en?: string }; response?: { status?: string } };
}

/** Egyptian wallet number in local 01xxxxxxxxx form; accepts +20 / 0020 prefixes. */
export function normalizeWalletPhone(phone: string): string {
  let mobile = phone.replace(/\D/g, "");
  if (mobile.startsWith("0020")) mobile = `0${mobile.slice(4)}`;
  else if (mobile.startsWith("20") && mobile.length === 12) mobile = `0${mobile.slice(2)}`;
  return mobile;
}

/** Send a Vodafone Cash (or any Egyptian wallet) request-to-pay to the user's phone. */
export async function requestKashierWallet(userId: string, email: string, tier: string, interval: string, phone: string, origin: string, gift = false, country = "", idempotencyKey = "", expected?: ExpectedTotal) {
  const mobile = normalizeWalletPhone(phone);
  if (!/^01[0125]\d{8}$/.test(mobile)) throw new Error("Enter your 11-digit wallet number starting with 01.");
  const o = await createKashierOrder(userId, tier, interval, "wallet", origin, gift, country, idempotencyKey, expected);
  // Retried attempt: the request-to-pay may already be on the phone.
  // Poll the existing order; never send a second request the user
  // could approve twice.
  if ("existing" in o && o.existing) return { orderId: o.orderId, amount: o.amount, currency: o.currency, pending: true as const };
  let res: Awaited<ReturnType<typeof fep>>;
  try {
    res = await fep(o.endpoint, "POST", o.hash, {
      apiOperation: "INITIATE_R2P", merchantId: o.merchantId, interactionSource: "ECOMMERCE",
      paymentMethod: { type: "wallet" },
      order: { reference: o.orderId, amount: o.amount, currency: o.currency },
      customer: { mobilePhone: mobile, reference: userId, email },
      serverWebhook: o.webhookUrl, reconciliation: { webhookUrl: o.webhookUrl },
    });
  } catch {
    // Unknown outcome: the request-to-pay may already be on the phone.
    // Return the pending order so the client polls THIS order instead of
    // sending a second request the user could approve twice.
    return { orderId: o.orderId, amount: o.amount, currency: o.currency, pending: true as const };
  }
  if (res.status !== "SUCCESS") {
    await db().from("payment_orders").update({ status: "failed" }).eq("id", o.orderId).eq("status", "pending");
    throw new Error(res.messages?.en || res.message || "This number isn't linked to a wallet.");
  }
  return { orderId: o.orderId, amount: o.amount, currency: o.currency };
}

/** Ask Kashier for the wallet result; settles the order on success (server-to-server, cannot be faked). */
export async function reconcileKashierWallet(userId: string, orderId: string) {
  const { data: order } = await db().from("payment_orders").select("id,status,user_id,method,tier,interval,amount,currency,purpose").eq("id", orderId).maybeSingle();
  if (!order || order.user_id !== userId) throw new Error("Order not found");
  if (order.status !== "pending" || order.method !== "wallet") return { status: order.status };
  const { merchantId } = await keys();
  const res = await fep(`${FEP}${encodeURIComponent(orderId)}`, "PUT", null, { apiOperation: "RECONCILE_WALLET", merchantId, paymentMethod: { type: "wallet" } });
  const state = String(res.response?.status || res.status || "").toUpperCase();
  if (state === "CAPTURED" || (state === "SUCCESS" && res.response?.status)) {
    const settled = await db().rpc("settle_payment_order", { p_order: orderId, p_ref: `wallet_${orderId}` });
    if (settled.error) throw new Error("Payment received but could not be activated yet. Please retry in a moment.");
    if (settled.data === true) trackPaymentCompleted(order, "kashier");
    return { status: "paid" };
  }
  if (state === "FAILURE" || state === "FAILED") {
    await db().from("payment_orders").update({ status: "failed" }).eq("id", orderId).eq("status", "pending");
    return { status: "failed" };
  }
  return { status: "pending" };
}

/** Verify Kashier's x-kashier-signature (HMAC over sorted signatureKeys) and settle the order once. */
export async function handleKashierWebhook(raw: string, signature: string) {
  const { apiKey } = await keys();
  const event = JSON.parse(raw) as { event?: string; data?: Record<string, unknown> };
  const data = event.data ?? {};
  const signed = Array.isArray(data.signatureKeys) ? (data.signatureKeys as unknown[]).filter((k): k is string => typeof k === "string").sort() : [];
  if (!signed.length || !signature) return { ok: false as const, status: 401 };
  // The signed-field list is attacker-supplied; without pinning the critical
  // fields, a valid signature over harmless fields could be replayed with
  // modified order/status. Amount/currency are then checked against the
  // server-priced order that the signed merchantOrderId pins.
  const required = ["merchantOrderId", "status"];
  if (!required.every((k) => signed.includes(k))) return { ok: false as const, status: 401 };
  const pairs = signed.map((k) => [k, String(data[k] ?? "")] as const);
  const candidates = [pairs.map(([k, v]) => `${k}=${v}`).join("&"), pairs.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")];
  let valid = false;
  for (const c of candidates) if (safeEqual(await hmacHex(apiKey, c), signature.toLowerCase())) valid = true;
  if (!valid) return { ok: false as const, status: 401 };

  const orderId = String(data.merchantOrderId ?? "");
  const status = String(data.status ?? "").toUpperCase();
  const ref = String(data.transactionId ?? data.kashierOrderId ?? orderId);
  const { data: order } = await db().from("payment_orders").select("id,amount,currency,status,method,user_id,tier,interval,purpose").eq("id", orderId).maybeSingle();
  if (!order) return { ok: true as const, status: 200 };
  // PAID is the other success spelling Kashier has used (the legacy Edge
  // webhook accepts it); the signed amount/currency check below still
  // pins it to the server-priced order before anything settles.
  if (status === "SUCCESS" || status === "PAID") {
    // Amount/currency must match the server-priced order exactly.
    if (Number(data.amount) !== Number(order.amount) || String(data.currency ?? "").toUpperCase() !== order.currency) {
      // Money may have moved but does not match the server-priced order:
      // never mark it failed (that invites a second payment) and never
      // settle it. Keep it pending for manual review/refund and alert.
      void captureServerError("[kashier] SUCCESS webhook amount/currency mismatch; order kept pending for review", {
        order_id: orderId, expected_amount: Number(order.amount), currency: order.currency,
      });
      return { ok: true as const, status: 200 };
    }
    // Legacy: a trial card check from before the trial was removed never grants a plan;
    // it settles the in-flight $1 check and schedules the first charge. No new trial
    // orders are created anymore, but deleting this branch would strand already-paid checks.
    if (order.method === "trial_card") {
      const card = savedCardFrom(data);
      const started = await db().rpc("start_card_trial", { p_order: orderId, p_token: card.token, p_agreement: card.agreement, p_masked: card.masked });
      if (started.error) throw new Error("Trial settlement failed");
      return { ok: true as const, status: 200 };
    }
    const settled = await db().rpc("settle_payment_order", { p_order: orderId, p_ref: ref });
    if (settled.error) throw new Error("Payment settlement failed");
    // Idempotent replay: settle returns false when already paid, so the
    // payment event fires exactly once per order.
    if (settled.data === true) trackPaymentCompleted(order, "kashier");
  } else if (status === "FAILURE" || status === "FAILED" || status === "DECLINED" || status === "REJECT") {
    await db().from("payment_orders").update({ status: "failed" }).eq("id", orderId).eq("status", "pending");
  }
  return { ok: true as const, status: 200 };
}

/** Charge saved cards whose period has ended (called by the private scheduler).
 * Also settles first charges for card trials started before the trial was removed. */
export async function chargeDueCards(origin: string) {
  const { merchantId, apiKey } = await keys();
  const { data: due, error } = await db().rpc("claim_due_card_charges");
  if (error) throw new Error(error.message);
  const rows = (due ?? []) as { user_id: string; tier: string; interval: string; card_token: string | null; card_agreement_id: string | null }[];
  if (!rows.length) return [];
  const results: { user: string; ok: boolean }[] = [];
  for (const row of rows) {
    const usd = priceOf(row.tier, row.interval);
    if (!row.card_token || usd === null) {
      await db().rpc("finish_card_charge", { p_user: row.user_id, p_ok: false, p_error: row.card_token ? "Plan unavailable" : "No saved card" });
      results.push({ user: row.user_id, ok: false });
      continue;
    }
    // A subscriber who bought at Egypt's fixed local price renews at that
    // same price, never at the FX-converted USD amount. Ladder steps are
    // the same EGP equivalent everywhere, so their amount alone cannot
    // prove Egypt — the order's billing_country does. Legacy orders (50%
    // era, no country recorded) fall back to amount / (1 - discount) =
    // Egypt price; only the 0%/50% legacy discounts are trusted for that
    // arithmetic, never a ladder discount.
    const egypt = egyptPriceOf(row.tier, row.interval);
    let fullAmount = await usdToEgp(usd);
    let billingCountry = "";
    if (egypt !== null) {
      const { data: last } = await db().from("payment_orders").select("amount,discount_percent,billing_country").eq("user_id", row.user_id).eq("status", "paid").eq("tier", row.tier).eq("interval", row.interval).order("created_at", { ascending: false }).limit(1).maybeSingle();
      billingCountry = typeof last?.billing_country === "string" ? last.billing_country : "";
      const lastDiscount = Number(last?.discount_percent || 0);
      const lastFull = last && !billingCountry && (lastDiscount === 0 || lastDiscount === 50)
        ? Math.round(Number(last.amount) * 100 / (100 - lastDiscount)) : null;
      if (billingCountry === "EG" || lastFull === egypt) { fullAmount = egypt; billingCountry = "EG"; }
    }
    const currency = "EGP";
    // Renewals go through the same atomic ladder RPC: each paid ladder
    // month advances the step ($1 -> $2 -> $6 -> regular price from
    // month four) with no extra bookkeeping here. A legacy trial_card
    // first charge has no prior paid monthly order, so it starts at
    // step 1. Yearly renewals pass the full amount for every step.
    const renewalRate = row.interval === "monthly" ? await egpRateCached() : null;
    const [step1Egp, step2Egp, step3Egp] = renewalRate !== null
      ? [1, 2, 6].map((stepUsd) => Math.ceil(stepUsd * renewalRate)) as [number, number, number]
      : [fullAmount, fullAmount, fullAmount];
    const ins = await db().rpc("create_kashier_ladder_order", { p_user: row.user_id, p_order: `ceyo_renew_${crypto.randomUUID().replace(/-/g, "")}`, p_tier: row.tier, p_interval: row.interval, p_full_usd: usd, p_full_egp: fullAmount, p_step1_egp: step1Egp, p_step2_egp: step2Egp, p_step3_egp: step3Egp, p_method: "card_renewal", p_country: billingCountry });
    const order = Array.isArray(ins.data) ? ins.data[0] : ins.data;
    if (ins.error || !order) {
      await db().rpc("finish_card_charge", { p_user: row.user_id, p_ok: false, p_error: "Order could not be created" });
      results.push({ user: row.user_id, ok: false });
      continue;
    }
    const orderId = String(order.id), amount = Number(order.amount);
    const hash = await hmacHex(apiKey, `/?payment=${merchantId}.${orderId}.${amount}.${currency}.${row.user_id}`);
    const card: Record<string, unknown> = { enable3DS: false, cardToken: row.card_token };
    if (row.card_agreement_id) card.agreement = { id: row.card_agreement_id };
    let res: Awaited<ReturnType<typeof fep>> & { response?: { status?: string; result?: string; transactionId?: string } };
    try {
      res = await fep(FEP, "POST", hash, {
        apiOperation: "PAY", merchantId, interactionSource: "CONTAUTH",
        paymentMethod: { type: "CARD", card },
        order: { reference: orderId, amount: String(amount), currency },
        customer: { reference: row.user_id },
        serverWebhook: `${origin}/api/public/kashier-webhook`,
        reconciliation: { webhookUrl: `${origin}/api/public/kashier-webhook` },
      }) as typeof res;
    } catch {
      // Unknown outcome: leave the order pending and the row "charging" for review; never charge twice.
      results.push({ user: row.user_id, ok: false });
      continue;
    }
    const paid = res.status === "SUCCESS" && (res.response?.result === "SUCCESS" || res.response?.status === "CAPTURED" || res.response?.status === "SUCCESS");
    if (paid) {
      const settled = await db().rpc("settle_payment_order", { p_order: orderId, p_ref: String(res.response?.transactionId || orderId) });
      if (settled.data === true) trackPaymentCompleted({ id: orderId, user_id: row.user_id, tier: row.tier, interval: row.interval, amount, currency }, "kashier");
      if (settled.error) {
        // Charged but not activated: leave the row "charging" for review instead
        // of marking success (plan missing) or failure (a retry could re-charge).
        results.push({ user: row.user_id, ok: false });
        continue;
      }
      await db().rpc("finish_card_charge", { p_user: row.user_id, p_ok: true, p_error: null });
    } else {
      await db().from("payment_orders").update({ status: "failed" }).eq("id", orderId).eq("status", "pending");
      await db().rpc("finish_card_charge", { p_user: row.user_id, p_ok: false, p_error: String(res.messages?.en || res.message || "Card declined").slice(0, 200) });
    }
    results.push({ user: row.user_id, ok: paid });
  }
  return results;
}
