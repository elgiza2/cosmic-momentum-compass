import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/legacyClient";
import { convertDisplayPrice, currencyForCountry } from "@/lib/payments/localPrices";
import { discountPercentForPrices, egyptPriceOf, priceOf, type BillingInterval, type Tier } from "@/lib/payments/plans";
import { countryFromTimeZone, methodsFor } from "@/lib/payments/regions";
import { getAuthState } from "@/lib/authStore";
import { isPlayApp } from "@/lib/native/playBilling";

type Quote = { country: string; provider?: string; methods?: string[]; amount: number; currency: string; usd?: number; fullAmount?: number; fullUsd?: number; discountPercent?: number; introEligible?: boolean; firstMonthUsd?: number | null; introStep?: number | null; introUsd?: number | null; ladderUsd?: number[] | null; approximate?: boolean };
async function quote(tier: Tier, interval: BillingInterval, signal: AbortSignal): Promise<Quote> {
  const { data } = await supabase.auth.getSession();
  const response = await fetch("/api/billing", {
    method: "POST", signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token || ""}` },
    body: JSON.stringify({ action: "quote", tier, interval, platform: isPlayApp() ? "google_play" : "web", tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "" }),
  });
  const result = await response.json();
  if (!response.ok || !Number.isFinite(result.amount) || !/^[A-Z]{3}$/.test(result.currency) || !/^[A-Z]{2}$/.test(result.country)) throw new Error("Local price is unavailable");
  return result;
}

export function useLocalPlanPrices(tier: Tier, hasYearly: boolean) {
  const owner = getAuthState().userId;
  const monthly = useQuery({ queryKey: ["plan-price", owner, tier, "monthly"], queryFn: ({ signal }) => quote(tier, "monthly", signal), staleTime: 60_000, retry: 1 });
  const yearly = useQuery({ queryKey: ["plan-price", owner, tier, "yearly"], queryFn: ({ signal }) => quote(tier, "yearly", signal), enabled: hasYearly, staleTime: 60_000, retry: 1 });
  const tzCountry = countryFromTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone || "");
  const displayCountry = tzCountry ?? monthly.data?.country ?? null;
  const currency = displayCountry ? currencyForCountry(displayCountry) : null;
  const needsConversion = !!currency && currency !== monthly.data?.currency;
  const rates = useQuery({
    queryKey: ["display-exchange-rates", "USD"], enabled: needsConversion, staleTime: 15 * 60_000, retry: 1,
    queryFn: async ({ signal }) => {
      const response = await fetch("/api/public/fx", { signal });
      const result = await response.json();
      if (!response.ok || result.base !== "USD" || !result.rates) throw new Error("Local price is unavailable");
      return result.rates as Record<string, number>;
    },
  });
  const local = (value: Quote | undefined) => {
    if (!value || !currency) return null;
    if (value.currency === currency) return value.amount;
    if (currency === "EGP" && value.currency === "EGP") return value.amount;
    // Charges are in EGP through Kashier; other countries see an indicative local amount from the USD price.
    const usd = value.currency === "USD" ? value.amount : value.usd;
    if (typeof usd !== "number" || !Number.isFinite(usd)) return null;
    if (currency === "USD") return usd;
    if (!rates.data) return null;
    try { return convertDisplayPrice(usd, currency, rates.data); } catch { return null; }
  };
  const rawMonth = local(monthly.data), rawYear = hasYearly ? local(yearly.data) : null;
  // Egypt lock (Dec 24, 2026): an Egyptian display must never be FX-derived.
  // Timezone said EG while the server quote could say US (missing IP-country
  // header), and the FX conversion path then invented EGP amounts that are
  // not the approved fixed prices (350/1,050/2,100 after the $1/$2/$6
  // ladder). The headline Egypt price is therefore ALWAYS the fixed
  // catalogue amount, intro-eligible or not: the quote's amount for an
  // intro step is the EGP equivalent of $1/$2/$6 (about EGP 47/94/282),
  // which is a checkout disclosure, never the plan price. The ladder is
  // communicated in USD (introUsd/ladderUsd) next to the fixed price.
  const egyptDisplay = displayCountry === "EG";
  const egyptMonthly = egyptPriceOf(tier, "monthly");
  const egyptYearly = egyptPriceOf(tier, "yearly");
  const month = egyptDisplay && monthly.data ? egyptMonthly : rawMonth;
  const year = egyptDisplay && hasYearly && yearly.data ? egyptYearly : rawYear;
  const error = monthly.isError || (hasYearly && yearly.isError) || (needsConversion && (rates.isError || (rates.isSuccess && month === null)));
  const fullMonthly = egyptDisplay && monthly.data ? egyptMonthly
    : monthly.data ? local({ ...monthly.data, amount: monthly.data.fullAmount ?? monthly.data.amount, usd: monthly.data.fullUsd ?? monthly.data.usd ?? 0 }) : null;
  // B4: show the catalogue USD price immediately while the local quote loads
  // instead of "…/mo" with disabled buttons. The quote is still awaited
  // before checkout is enabled (ready stays false), and the fine print marks
  // the placeholder as approximate. Currency/region logic is unchanged.
  const loadingQuote = (monthly.isFetching || (hasYearly && yearly.isFetching) || rates.isFetching) && month === null;
  if (loadingQuote) {
    // Egypt lock while loading (v2, Dec 24): an Egyptian display shows the
    // fixed EGP catalogue (350/1,050/2,100; yearly 3,500/10,500/21,000)
    // from the first paint — never the USD catalogue relabelled or flipped
    // in later (Plus yearly USD 199 read as "EGP 199"). Display only:
    // ready stays false until the server quote confirms the charge.
    if (egyptDisplay && egyptMonthly !== null) return { monthly: egyptMonthly, fullMonthly: egyptMonthly, discountPercent: 0, introEligible: false, firstMonthUsd: null, introStep: null, introUsd: null, ladderUsd: null, yearly: hasYearly ? egyptYearly : null, currency: "EGP", country: "EG", methods: methodsFor("EG"), provider: monthly.data?.provider ?? null, approximate: false, error: false, ready: false, retry: () => { void monthly.refetch(); if (hasYearly) void yearly.refetch(); if (needsConversion) void rates.refetch(); } };
    const m = priceOf(tier, "monthly"), y = hasYearly ? priceOf(tier, "yearly") : null;
    if (m !== null) return { monthly: m, fullMonthly: m, discountPercent: 0, introEligible: false, firstMonthUsd: null, introStep: null, introUsd: null, ladderUsd: null, yearly: y, currency: "USD", country: displayCountry, methods: displayCountry ? methodsFor(displayCountry) : (monthly.data?.methods ?? []), provider: monthly.data?.provider ?? null, approximate: true, error: false, ready: false, retry: () => { void monthly.refetch(); if (hasYearly) void yearly.refetch(); if (needsConversion) void rates.refetch(); } };
  }
  // When the local quote or exchange rates fail, show the catalogue USD price instead of "…".
  const fallback = !monthly.isFetching && !(hasYearly && yearly.isFetching) && !rates.isFetching && (month === null || (hasYearly && year === null));
  if (fallback) {
    // Egypt lock on error (v2): no USD fallback for an Egyptian display and
    // checkout stays disabled (ready: false, error: true) until a quote
    // succeeds — the fixed EGP price is shown, never charged from here.
    if (egyptDisplay && egyptMonthly !== null) return { monthly: egyptMonthly, fullMonthly: egyptMonthly, discountPercent: 0, introEligible: false, firstMonthUsd: null, introStep: null, introUsd: null, ladderUsd: null, yearly: hasYearly ? egyptYearly : null, currency: "EGP", country: "EG", methods: methodsFor("EG"), provider: monthly.data?.provider ?? null, approximate: false, error: true, ready: false, retry: () => { void monthly.refetch(); if (hasYearly) void yearly.refetch(); if (needsConversion) void rates.refetch(); } };
    const m = priceOf(tier, "monthly"), y = hasYearly ? priceOf(tier, "yearly") : null;
    if (m !== null) return { monthly: m, fullMonthly: m, discountPercent: 0, introEligible: false, firstMonthUsd: null, introStep: null, introUsd: null, ladderUsd: null, yearly: y, currency: "USD", country: displayCountry, methods: displayCountry ? methodsFor(displayCountry) : (monthly.data?.methods ?? []), provider: monthly.data?.provider ?? null, approximate: false, error: false, ready: !hasYearly || y !== null, retry: () => { void monthly.refetch(); if (hasYearly) void yearly.refetch(); if (needsConversion) void rates.refetch(); } };
  }
  // Yearly quote (or the FX rates it needs) still in flight after the monthly
  // price resolved: keep the catalogue yearly price as the placeholder instead
  // of "…/yr" when the user toggles to yearly in that window. Display only;
  // checkout stays disabled until the real quote arrives (ready: false).
  if (hasYearly && year === null && month !== null && (monthly.isFetching || yearly.isFetching || rates.isFetching)) {
    // Egypt: the yearly placeholder is the fixed EGP yearly price, never
    // the USD yearly catalogue (199/599/999) under an EGP currency label.
    const y = egyptDisplay ? egyptYearly : priceOf(tier, "yearly");
    if (y !== null) return { monthly: month, fullMonthly, discountPercent: discountPercentForPrices(fullMonthly, month), introEligible: monthly.data?.introEligible === true, firstMonthUsd: monthly.data?.firstMonthUsd ?? null, introStep: monthly.data?.introStep ?? null, introUsd: monthly.data?.introUsd ?? null, ladderUsd: monthly.data?.ladderUsd ?? null, yearly: y, currency, country: displayCountry, methods: displayCountry ? methodsFor(displayCountry) : (monthly.data?.methods ?? []), provider: monthly.data?.provider ?? null, approximate: egyptDisplay ? false : true, error, ready: false, retry: () => { void monthly.refetch(); if (hasYearly) void yearly.refetch(); if (needsConversion) void rates.refetch(); } };
  }
  // Badge percent is derived from the displayed pair only: Egypt's
  // headline equals the regular fixed price (350 = 350), so no badge;
  // elsewhere the intro amount vs the regular amount in the same
  // display currency gives the true percent. The server percent is
  // never trusted next to a different-currency pair.
  return { monthly: month, fullMonthly, discountPercent: discountPercentForPrices(fullMonthly, month), introEligible: monthly.data?.introEligible === true, firstMonthUsd: monthly.data?.firstMonthUsd ?? null, introStep: monthly.data?.introStep ?? null, introUsd: monthly.data?.introUsd ?? null, ladderUsd: monthly.data?.ladderUsd ?? null, yearly: year, currency, country: displayCountry, methods: displayCountry ? methodsFor(displayCountry) : (monthly.data?.methods ?? []), provider: monthly.data?.provider ?? null, approximate: egyptDisplay ? false : needsConversion || monthly.data?.approximate === true, error,
    // Fail closed (egypt-v2): an errored quote/rates fetch never enables
    // checkout, even when a locked display price is on screen.
    ready: !error && month !== null && (!hasYearly || year !== null),
    retry: () => { void monthly.refetch(); if (hasYearly) void yearly.refetch(); if (needsConversion) void rates.refetch(); },
  };
}