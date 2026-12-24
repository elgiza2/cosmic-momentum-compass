import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const plan = { tier: z.enum(["plus", "pro", "ultra"]), interval: z.enum(["monthly", "yearly"]) };
// Campaign attribution captured client-side after consent; re-sanitized on
// the server before it is stored with the order (never trusted as-is).
const attribution = z.object({
  first: z.record(z.string(), z.unknown()),
  last: z.record(z.string(), z.unknown()),
}).optional();
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("quote"), ...plan, tz: z.string().max(64).default(""), platform: z.enum(["web", "google_play"]).default("web"), gift: z.boolean().default(false) }),
  z.object({ action: z.literal("kashier_card"), ...plan, gift: z.boolean().default(false), tz: z.string().max(64).default(""), attribution }),
  z.object({ action: z.literal("kashier_wallet"), ...plan, phone: z.string().min(8).max(20), gift: z.boolean().default(false), tz: z.string().max(64).default(""), attribution }),
  z.object({ action: z.literal("kashier_wallet_check"), orderId: z.string().min(5).max(80) }),
  z.object({ action: z.literal("dodo"), ...plan, country: z.string().max(2).default(""), attribution }),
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
]);

/** Store sanitized attribution on the order. The attribution column ships
 * in docs/sql/20261222-attribution-and-cancel.sql (not applied live yet);
 * until then this is a no-op and never blocks checkout. */
async function persistOrderAttribution(orderId: string, raw: unknown) {
  try {
    const { sanitizeAttributionRecord } = await import("@/lib/analytics/attribution");
    const record = sanitizeAttributionRecord(raw);
    if (!record || !orderId) return;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await (supabaseAdmin as any).from("payment_orders").update({ attribution: record }).eq("id", orderId);
  } catch { /* attribution must never break payment */ }
}

function countryOf(request: Request): string | null {
  // Pricing country must come from a header the platform overwrites, never
  // from the client: cf-ipcountry is only trustworthy on our Cloudflare zone
  // (a direct *.vercel.app hit can spoof it and buy Egypt pricing), and the
  // browser timezone is client-chosen, so it never decides price.
  // Fail closed (v2, Dec 24): a missing/unknown header used to fall back
  // silently to "US", so an Egyptian buyer was quoted and charged the
  // FX-converted price (Plus EGP 1,078) instead of fixed EGP 350. Unknown
  // country is now null and web quote/checkout answer 503 asking to
  // confirm the country — no price is sold on a guessed country.
  const host = new URL(request.url).hostname.toLowerCase();
  const onCloudflareZone = host === "ceyo.si" || host.endsWith(".ceyo.si");
  const h = (onCloudflareZone ? request.headers.get("cf-ipcountry") : null)
    || request.headers.get("x-vercel-ip-country") || "";
  if (/^[A-Z]{2}$/.test(h) && h !== "XX") return h;
  return null;
}

/** 503 with a country-confirmation message; never a guessed-country price. */
class CountryUnconfirmed extends Error {
  constructor() { super("We couldn't confirm your country, so checkout is paused. Please check your connection and try again."); }
}
function requireCountry(request: Request): string {
  const country = countryOf(request);
  if (!country) throw new CountryUnconfirmed();
  return country;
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
          const { priceOf, egyptPriceOf, introStepUsd, introLadderPriceUsd, discountPercentForPrices, INTRO_LADDER_USD } = await import("@/lib/payments/plans");
          // Google Play quotes are display-only approximations (Play sets
          // and charges its own price, never Kashier FX), so they keep a
          // US display default; every web quote fails closed without a
          // confirmed country (egypt-v2, kept in the Dec 24 merge).
          const country = i.platform === "google_play" ? countryOf(request) ?? "US" : requireCountry(request);
          const fullUsd = priceOf(i.tier, i.interval) ?? 0;
          const provider = i.gift ? "kashier" : providerFor(country);
          // Intro ladder $1/$2/$6 for the first three paid monthly
          // months (web/Kashier only; Play has its own offer,
          // gifts/yearly never). The current step is verified in the
          // database and fails closed until the ladder SQL is applied —
          // never quote a step price that checkout cannot charge.
          const step = !i.gift && provider === "kashier" && i.platform !== "google_play"
            ? await k.subscriptionIntroStep(auth.userId, i.interval) : 0;
          const introStep = step === 0 ? null : step;
          const introUsd = introStepUsd(introStep);
          const introEligible = introStep !== null;
          const usd = introLadderPriceUsd(fullUsd, introStep);
          const egypt = country === "EG" ? egyptPriceOf(i.tier, i.interval) : null;
          const fullAmount = provider === "kashier" ? egypt ?? await k.usdToEgpCached(fullUsd) : fullUsd;
          const local = { amount: provider === "kashier" ? (introUsd !== null ? await k.usdToEgpCached(introUsd) : fullAmount) : usd, currency: provider === "kashier" ? "EGP" : "USD" };
          // Badge percent from the actual charged pair in one currency:
          // Egypt step ~EGP 54 vs fixed EGP 350 is -85%, not the USD
          // ladder's -95% ($1 vs $20).
          const discountPercent = introStep ? discountPercentForPrices(fullAmount, local.amount) : 0;
          // Gift orders settle through Kashier even if Dodo is re-enabled, so
          // their methods never borrow Dodo's local wallets; Vodafone Cash is
          // Egypt-only in both cases.
          const methods = i.gift ? (country === "EG" ? ["Card", "Vodafone Cash"] : ["Card"]) : methodsFor(country);
          // introStep/introUsd/ladderUsd are the ladder contract;
          // introEligible + firstMonthUsd (= current step price) stay
          // for copy/UI files not yet migrated.
          return Response.json({ country, provider, methods, usd, fullUsd, fullAmount, discountPercent, introStep, introUsd, ladderUsd: [...INTRO_LADDER_USD], introEligible, firstMonthUsd: introUsd, approximate: i.platform === "google_play", ...local }, { headers: { "cache-control": "no-store" } });
        }
        case "kashier_card": {
          const order = await k.createKashierOrder(auth.userId, i.tier, i.interval, "card", origin, i.gift, requireCountry(request));
          await persistOrderAttribution(order.orderId, i.attribution);
          return Response.json(order);
        }
        case "kashier_wallet": {
          // Vodafone Cash is an Egyptian wallet: the quote never offers it
          // outside Egypt, and the server must not accept it there either
          // (a direct API call bypassed the UI and sent an R2P abroad).
          const country = requireCountry(request);
          if (country !== "EG") throw new Error("Vodafone Cash is available in Egypt only. Please pay by card.");
          const order = await k.requestKashierWallet(auth.userId, await email(), i.tier, i.interval, i.phone, origin, i.gift, country);
          await persistOrderAttribution(order.orderId, i.attribution);
          return Response.json(order);
        }
        case "kashier_wallet_check": return Response.json(await k.reconcileKashierWallet(auth.userId, i.orderId));
        case "dodo": {
          const { DODO_ENABLED } = await import("@/lib/payments/regions");
          if (!DODO_ENABLED) throw new k.PaymentsUnavailable("Dodo is paused");
          const { createDodoCheckout } = await import("@/lib/payments/dodo.server");
          const checkout = await createDodoCheckout(auth.userId, await email(), i.tier, i.interval, i.country.toUpperCase(), origin);
          await persistOrderAttribution(checkout.orderId, i.attribution);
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
      const unconfirmed = e instanceof CountryUnconfirmed;
      return Response.json(
        { error: unconfirmed ? (e as Error).message : off ? "Payments are not available right now" : (e as Error).message.slice(0, 200) },
        { status: off || unconfirmed ? 503 : 400, headers: { "cache-control": "no-store" } },
      );
    }
  },
} } });
