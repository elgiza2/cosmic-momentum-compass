import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const plan = { tier: z.enum(["plus", "pro", "ultra"]), interval: z.enum(["monthly", "yearly"]) };
// One key per checkout attempt (client-generated, 32 hex): retries of
// the same attempt reuse the same pending order server-side.
const idempotencyKey = z.string().regex(/^[0-9a-f]{32}$/).optional();
// Campaign attribution captured client-side after consent; re-sanitized on
// the server before it is stored with the order (never trusted as-is).
const attribution = z.object({
  first: z.record(z.string(), z.unknown()),
  last: z.record(z.string(), z.unknown()),
}).optional();
// Meta browser ids + consent evidence captured in the browser (where
// Do-Not-Track is visible) for the server CAPI copies. consent is only
// ever true when hasTrackingConsent() passed client-side; the server
// re-validates fbp/fbc shapes and never trusts them as identity.
const meta = z.object({
  consent: z.boolean(),
  fbp: z.string().max(80).nullable().optional(),
  fbc: z.string().max(560).nullable().optional(),
  checkoutEventId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/).optional(),
}).optional();
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("quote"), ...plan, platform: z.enum(["web", "google_play"]).default("web"), gift: z.boolean().default(false) }),
  // expectedAmount/expectedCurrency are the total the checkout sheet
  // displayed from the server quote. They never price the order (the
  // server resolver does); they only let the server refuse to charge a
  // different total than the one shown (FX/step moved between quote
  // and order) instead of silently charging the new amount.
  z.object({ action: z.literal("kashier_card"), ...plan, gift: z.boolean().default(false), idempotencyKey, expectedAmount: z.number().positive().max(10_000_000).optional(), expectedCurrency: z.enum(["EGP", "USD"]).optional(), attribution, meta }),
  z.object({ action: z.literal("kashier_wallet"), ...plan, phone: z.string().min(8).max(20), gift: z.boolean().default(false), idempotencyKey, expectedAmount: z.number().positive().max(10_000_000).optional(), expectedCurrency: z.enum(["EGP", "USD"]).optional(), attribution, meta }),
  z.object({ action: z.literal("kashier_wallet_check"), orderId: z.string().min(5).max(80) }),
  z.object({ action: z.literal("dodo"), ...plan, idempotencyKey, attribution, meta }),
  z.object({ action: z.literal("dodo_check"), orderId: z.string().min(5).max(80) }),
  z.object({ action: z.literal("play"), ...plan, purchaseToken: z.string().min(10).max(4096) }),
  z.object({ action: z.literal("play_gift"), ...plan, purchaseToken: z.string().min(10).max(4096) }),
  z.object({ action: z.literal("play_restore"), purchaseToken: z.string().min(10).max(4096) }),
  // The 7-day free trial was cancelled Dec 23, 2026: start_trial stays
  // in the schema only so stale clients get a clear rejection (it never
  // calls an RPC); cancel_trial remains for legacy active trials.
  z.object({ action: z.literal("start_trial"), platform: z.enum(["web", "google_play"]) }),
  z.object({ action: z.literal("cancel_trial"), platform: z.enum(["web", "google_play"]) }),
  // Self-serve cancellation of a paid web subscription (see
  // src/lib/payments/cancelSubscription.ts for the honest state machine).
  z.object({ action: z.literal("cancel_subscription") }),
  // Signup/login attribution persistence (profiles.attribution) +
  // consent-gated CAPI CompleteRegistration. See recordUserAttribution.
  z.object({ action: z.literal("record_attribution"), attribution, meta }),
]);

/** Store sanitized attribution on the order. The attribution column ships
 * in docs/sql/20261222-attribution-and-cancel.sql (not applied live yet);
 * until then this is a no-op and never blocks checkout. */
async function persistOrderAttribution(orderId: string, raw: unknown, rawMeta?: unknown) {
  try {
    const { sanitizeAttributionRecord } = await import("@/lib/analytics/attribution");
    const { sanitizeMetaBrowserIds } = await import("@/lib/analytics/metaCapi.server");
    const record = sanitizeAttributionRecord(raw);
    const m = rawMeta && typeof rawMeta === "object" ? (rawMeta as Record<string, unknown>) : null;
    const consent = m?.consent === true;
    // Explicit non-consent must not store the record: stored touches are
    // later read as consent evidence at settle time.
    if (m && m.consent === false) return;
    // Consent evidence is stored even for organic buyers (no UTM record):
    // without it the settle-time CAPI Purchase cannot tell a consented
    // buyer from one who never accepted tracking, and must skip both.
    if ((!record && !consent) || !orderId) return;
    const { fbp, fbc } = sanitizeMetaBrowserIds(m);
    const stored = { ...(record ?? {}), ...(consent ? { consent: true, ...(fbp ? { fbp } : {}), ...(fbc ? { fbc } : {}) } : {}) };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await (supabaseAdmin as any).from("payment_orders").update({ attribution: stored }).eq("id", orderId);
  } catch { /* attribution must never break payment */ }
}

/** Server CAPI InitiateCheckout, same event_id the browser pixel used
 * for this sheet opening, priced from the created order row. Consent
 * only; fail-soft; a real failure alerts (throttled) like Purchase. */
async function trackInitiateCheckoutCapi(input: { userId: string; orderId: string; amount?: unknown; currency?: string; tier: string; interval: string; meta?: { consent: boolean; fbp?: string | null; fbc?: string | null; checkoutEventId?: string } }) {
  try {
    if (!input.meta?.consent || !input.meta.checkoutEventId) return;
    const { sendMetaCapiEvent, sanitizeMetaBrowserIds } = await import("@/lib/analytics/metaCapi.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await (supabaseAdmin as any).auth.admin.getUserById(input.userId).catch(() => ({ data: null }));
    const { fbp, fbc } = sanitizeMetaBrowserIds(input.meta);
    const result = await sendMetaCapiEvent({
      eventName: "InitiateCheckout",
      eventId: input.meta.checkoutEventId,
      value: Number(input.amount) || undefined,
      currency: input.currency,
      contentName: `Ceyo ${input.tier}`,
      contentId: `${input.tier}-${input.interval}`,
      email: data?.user?.email ?? null,
      externalId: input.userId,
      fbp, fbc,
      eventSourceUrl: "https://web.ceyo.si/settings/plans",
    });
    if (!result.sent && result.reason !== "not_configured") {
      const { opsAlert } = await import("@/lib/observability/alert.server");
      opsAlert("meta-capi", `InitiateCheckout CAPI failed (${result.reason ?? "unknown"}) for order ${input.orderId}`);
    }
  } catch { /* measurement must never break checkout */ }
}

/**
 * Persist campaign attribution on the USER (profiles.attribution, SQL
 * 20261224-user-attribution.sql) — previously only the order carried
 * it, so a signup that never paid lost its campaign entirely.
 * First-touch is immutable; last-touch refreshes only from a newer
 * consented landing. The first write also fires the consent-gated
 * CAPI CompleteRegistration (event_id signup-<userId>, the same id the
 * browser pixel now sends) but only for a genuinely new account
 * (<15 min old, checked server-side from auth created_at), so logins
 * and replays cannot mint registrations. Until the SQL is applied the
 * update errors and this returns recorded:false with no CAPI send —
 * apply SQL before enabling META_CAPI_ACCESS_TOKEN (see lane README).
 */
async function recordUserAttribution(userId: string, raw: unknown, rawMeta?: unknown) {
  const { sanitizeAttributionRecord } = await import("@/lib/analytics/attribution");
  const { sanitizeMetaBrowserIds, metaIdsFromAttribution, sendMetaCapiEvent } = await import("@/lib/analytics/metaCapi.server");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as any;
  const record = sanitizeAttributionRecord(raw);
  const m = rawMeta && typeof rawMeta === "object" ? (rawMeta as Record<string, unknown>) : null;
  const consent = m?.consent === true;
  if (m && m.consent === false) return { recorded: false, reason: "no_consent" };
  if (!record && !consent) return { recorded: false, reason: "no_consent_or_attribution" };
  const { fbp, fbc } = sanitizeMetaBrowserIds(m);
  const { data: profile, error: readError } = await db.from("profiles").select("attribution").eq("id", userId).maybeSingle();
  if (readError || !profile) return { recorded: false, reason: "profile_attribution_unavailable" };
  const existing = profile.attribution && typeof profile.attribution === "object" ? profile.attribution : null;
  const existingRecord = sanitizeAttributionRecord(existing);
  const isFirstWrite = !existing;
  // First CONSENTED write, not first write ever: a legacy attribution row
  // without the consent flag must not permanently suppress the signup
  // CAPI event. Same event_id makes any race dedupe in Meta.
  const isFirstConsentedWrite = existing?.consent !== true;
  const merged = {
    ...(existingRecord ?? record ?? {}),
    // First-touch immutable once stored; last-touch from the newer record.
    ...(existingRecord && record ? { first: existingRecord.first, last: record.last } : {}),
    ...(consent ? { consent: true, ...(fbp ? { fbp } : {}), ...(fbc ? { fbc } : {}) } : {}),
    recorded_at: new Date().toISOString(),
  };
  const { data: updated, error } = await db.from("profiles").update({ attribution: merged }).eq("id", userId).select("id");
  if (error || !updated?.length) return { recorded: false, reason: "profile_attribution_unavailable" };
  if (isFirstConsentedWrite && consent) {
    try {
      const { data } = await db.auth.admin.getUserById(userId);
      const createdMs = data?.user?.created_at ? Date.parse(data.user.created_at) : NaN;
      if (Number.isFinite(createdMs) && Date.now() - createdMs < 15 * 60 * 1000) {
        const ids = metaIdsFromAttribution(merged);
        const result = await sendMetaCapiEvent({
          eventName: "CompleteRegistration",
          eventId: `signup-${userId}`,
          contentName: "Account created",
          email: data?.user?.email ?? null,
          externalId: userId,
          fbclid: ids.fbclid, fbclidAt: ids.fbclidAt, fbp: ids.fbp, fbc: ids.fbc,
          eventSourceUrl: "https://web.ceyo.si/",
        });
        if (!result.sent && result.reason !== "not_configured") {
          const { opsAlert } = await import("@/lib/observability/alert.server");
          opsAlert("meta-capi", `CompleteRegistration CAPI failed (${result.reason ?? "unknown"}) for a new signup`);
        }
      }
    } catch { /* registration measurement must never break signup */ }
  }
  return { recorded: true, firstWrite: isFirstWrite };
}

/** IP country from a header the platform overwrites, or null.
 * Pricing country must never come from the client (timezone, language,
 * Accept-Language, or a body field are all client-chosen): cf-ipcountry
 * is only trustworthy on our Cloudflare zone (a direct *.vercel.app hit
 * can spoof it and buy Egypt pricing). Unknown country is null, NOT a
 * "US" fallback — the old fallback priced an Egyptian buyer at the
 * FX-converted USD catalogue (EGP 1,078/3,234/6,468) while their browser
 * timezone made the UI claim Egypt + Vodafone Cash. Callers fail with a
 * payments-unavailable error state instead of quoting a wrong price. */
function countryOf(request: Request): string | null {
  const host = new URL(request.url).hostname.toLowerCase();
  const onCloudflareZone = host === "ceyo.si" || host.endsWith(".ceyo.si");
  const h = ((onCloudflareZone ? request.headers.get("cf-ipcountry") : null)
    || request.headers.get("x-vercel-ip-country") || "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(h) && h !== "XX" ? h : null;
}

/** Signed-in billing: Kashier Direct API (Egypt card/Vodafone Cash in fixed EGP;
 * while Dodo is paused, other web countries also get Kashier card charged in
 * converted EGP — disclosed in checkout), Dodo checkout (rest of world, only
 * when DODO_ENABLED), Google Play (Android). Gift web orders are Kashier-only. */
export const Route = createFileRoute("/api/billing")({ server: { handlers: {
  POST: async ({ request }) => {
    const { authenticate } = await import("@/lib/ceyo/auth.server");
    const auth = await authenticate(request).catch(() => null);
    if (!auth) return new Response("Unauthorized", { status: 401 });
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return new Response("Invalid request", { status: 400 });
    const k = await import("@/lib/payments/kashier.server");
    const origin = new URL(request.url).origin;
    const email = async () => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data } = await supabaseAdmin.auth.admin.getUserById(auth.userId);
      return data.user?.email ?? "";
    };
    try {
      const i = parsed.data;
      switch (i.action) {
        case "quote": {
          const { providerFor, methodsFor } = await import("@/lib/payments/regions");
          const { resolveServerPrice, INTRO_LADDER_USD } = await import("@/lib/payments/plans");
          const country = countryOf(request);
          if (!country) throw new k.PaymentsUnavailable("Pricing country could not be determined");
          const provider = i.gift ? "kashier" : providerFor(country);
          // Intro ladder $1/$2/$6 for the first three paid monthly
          // months (web/Kashier only; Play has its own offer,
          // gifts/yearly never). The current step is verified in the
          // database and fails closed until the ladder SQL is applied —
          // never quote a step price that checkout cannot charge.
          const step = !i.gift && provider === "kashier" && i.platform !== "google_play"
            ? await k.subscriptionIntroStep(auth.userId, i.interval) : 0;
          // One resolver for quote and checkout (kashier.server uses the
          // same plans.ts functions): Egypt regular = fixed EGP table,
          // intro step = EGP equivalent of $1/$2/$6 at the server rate,
          // non-Egypt Kashier = USD catalogue converted to EGP (Dodo
          // paused, disclosed). Client-sent amount/currency/country/tz
          // are not in the schema and cannot influence this.
          const needsRate = provider === "kashier" && (step !== 0 || country !== "EG");
          const price = resolveServerPrice({
            country, tier: i.tier, interval: i.interval,
            introStep: step === 0 ? null : step, provider,
            egpPerUsd: needsRate ? await k.egpRateCached() : null,
          });
          if (!price) throw new k.PaymentsUnavailable("Price could not be determined");
          // Gift orders settle through Kashier even if Dodo is re-enabled, so
          // their methods never borrow Dodo's local wallets; Vodafone Cash is
          // Egypt-only in both cases. Methods come from the same server
          // country as the price, so plans copy and the gateway agree.
          const methods = i.gift ? (country === "EG" ? ["Card", "Vodafone Cash"] : ["Card"]) : methodsFor(country);
          return Response.json({
            country, provider, methods,
            amount: price.amount, currency: price.currency,
            fullAmount: price.fullAmount, usd: price.usd, fullUsd: price.fullUsd,
            discountPercent: price.discountPercent,
            introStep: price.introStep, introUsd: price.introUsd,
            ladderUsd: [...INTRO_LADDER_USD],
            introEligible: price.introStep !== null, firstMonthUsd: price.introUsd,
            approximate: i.platform === "google_play",
          }, { headers: { "cache-control": "no-store" } });
        }
        case "kashier_card": {
          const country = countryOf(request);
          if (!country) throw new k.PaymentsUnavailable("Pricing country could not be determined");
          const order = await k.createKashierOrder(auth.userId, i.tier, i.interval, "card", origin, i.gift, country, i.idempotencyKey ?? "", i.expectedAmount !== undefined ? { amount: i.expectedAmount, currency: i.expectedCurrency ?? "EGP" } : undefined);
          await persistOrderAttribution(order.orderId, i.attribution, i.meta);
          void trackInitiateCheckoutCapi({ userId: auth.userId, orderId: order.orderId, amount: order.amount, currency: order.currency, tier: i.tier, interval: i.interval, meta: i.meta });
          return Response.json(order);
        }
        case "kashier_wallet": {
          // Vodafone Cash is an Egyptian wallet: the quote never offers it
          // outside Egypt, and the server must not accept it there either
          // (a direct API call bypassed the UI and sent an R2P abroad).
          const country = countryOf(request);
          if (!country) throw new k.PaymentsUnavailable("Pricing country could not be determined");
          if (country !== "EG") throw new Error("Vodafone Cash is available in Egypt only. Please pay by card.");
          const order = await k.requestKashierWallet(auth.userId, await email(), i.tier, i.interval, i.phone, origin, i.gift, country, i.idempotencyKey ?? "", i.expectedAmount !== undefined ? { amount: i.expectedAmount, currency: i.expectedCurrency ?? "EGP" } : undefined);
          await persistOrderAttribution(order.orderId, i.attribution, i.meta);
          void trackInitiateCheckoutCapi({ userId: auth.userId, orderId: order.orderId, amount: order.amount, currency: order.currency, tier: i.tier, interval: i.interval, meta: i.meta });
          return Response.json(order);
        }
        case "kashier_wallet_check": return Response.json(await k.reconcileKashierWallet(auth.userId, i.orderId));
        case "dodo": {
          const { DODO_ENABLED } = await import("@/lib/payments/regions");
          if (!DODO_ENABLED) throw new k.PaymentsUnavailable("Dodo is paused");
          const { createDodoCheckout } = await import("@/lib/payments/dodo.server");
          const country = countryOf(request);
          if (!country) throw new k.PaymentsUnavailable("Pricing country could not be determined");
          const checkout = await createDodoCheckout(auth.userId, await email(), i.tier, i.interval, country, origin);
          await persistOrderAttribution(checkout.orderId, i.attribution, i.meta);
          // Dodo previously had no server InitiateCheckout copy at all.
          void trackInitiateCheckoutCapi({ userId: auth.userId, orderId: checkout.orderId, amount: checkout.amount, currency: checkout.currency, tier: i.tier, interval: i.interval, meta: i.meta });
          return Response.json(checkout);
        }
        case "dodo_check": {
          const { confirmDodo } = await import("@/lib/payments/dodo.server");
          return Response.json(await confirmDodo(auth.userId, i.orderId));
        }
        case "play": {
          const { verifyPlayPurchase } = await import("@/lib/payments/googlePlay.server");
          return Response.json(await verifyPlayPurchase(auth.userId, i.tier, i.interval, i.purchaseToken));
        }
        case "play_gift": {
          const { verifyPlayGift } = await import("@/lib/payments/googlePlay.server");
          return Response.json(await verifyPlayGift(auth.userId, i.tier, i.interval, i.purchaseToken));
        }
        case "play_restore": {
          const { restorePlayPurchase } = await import("@/lib/payments/googlePlay.server");
          return Response.json(await restorePlayPurchase(auth.userId, i.purchaseToken));
        }
        case "start_trial": {
          // Cancelled Dec 23, 2026 — always reject, on every platform,
          // without touching any RPC. The intro ladder ($1/$2/$6)
          // replaces the trial.
          throw new Error("The free trial is no longer available. Your first three paid months are $1, $2 and $6.");
        }
        case "cancel_trial": {
          if (i.platform !== "web") throw new Error("The free trial is available on the web");
          return Response.json(await k.cancelTrial(auth.userId), { headers: { "cache-control": "no-store" } });
        }
        case "record_attribution": {
          return Response.json(await recordUserAttribution(auth.userId, i.attribution, i.meta));
        }
        case "cancel_subscription": {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { cancelOutcome, isActivePeriod } = await import("@/lib/payments/cancelSubscription");
          const db = supabaseAdmin as any;
          const { data: sub } = await db.from("subscriptions")
            .select("provider,current_period_end,plan")
            .eq("user_id", auth.userId)
            .order("current_period_end", { ascending: false })
            .limit(1)
            .maybeSingle();
          const provider = typeof sub?.provider === "string" ? sub.provider : null;
          const currentPeriodEnd = typeof sub?.current_period_end === "string" ? sub.current_period_end : null;
          let recorded = false;
          let autoChargeCancelled = false;
          if (provider !== "google_play" && isActivePeriod(currentPeriodEnd)) {
            // Stop any saved-card automatic charge first (legacy card
            // billing); a normal Kashier period simply expires unpaid.
            const { data: stopped, error: stopError } = await db.from("card_billing")
              .update({ status: "cancelled" })
              .eq("user_id", auth.userId)
              .in("status", ["active", "charging"])
              .select("user_id");
            // A failed stop must not be reported as a recorded cancel:
            // the saved card could still be charged at period end.
            if (stopError) throw new Error("Could not stop the automatic charge. Please try again.");
            autoChargeCancelled = Array.isArray(stopped) && stopped.length > 0;
            // Record cancel-at-period-end. The columns ship in
            // docs/sql/20261222-attribution-and-cancel.sql; until applied
            // this update errors and recorded stays false, so the UI shows
            // the email fallback rather than claiming a recorded cancel.
            const { error } = await db.from("subscriptions")
              .update({ cancel_at_period_end: true, cancelled_at: new Date().toISOString() })
              .eq("user_id", auth.userId)
              .gt("current_period_end", new Date().toISOString());
            recorded = !error;
          }
          const outcome = cancelOutcome({ provider, currentPeriodEnd, recorded, autoChargeCancelled });
          return Response.json(outcome, { headers: { "cache-control": "no-store" } });
        }
      }
    } catch (e) {
      const off = e instanceof k.PaymentsUnavailable;
      return Response.json({ error: off ? "Payments are not available right now" : (e as Error).message.slice(0, 200) }, { status: off ? 503 : 400, headers: { "cache-control": "no-store" } });
    }
  },
} } });
