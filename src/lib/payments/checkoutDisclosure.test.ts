import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Source guards for checkout/trial/cancel disclosure fixes (Dec 22 review):
 * amounts follow the billing country, gift checkout never says
 * "subscription", and a verified payment/redeem shows the plan at once. */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("checkout disclosure guards", () => {
  it("gift checkout is a one-time code purchase, never a subscription", () => {
    const sheet = read("../../components/billing/CheckoutSheet.tsx");
    expect(sheet).toContain("One-time gift card");
    expect(sheet).toContain('gift ? "Buy gift card" : "Subscribe"');
    expect(sheet).toContain("invalidateEffectivePlan()");
  });

  it("gift page headline shows the EGP charge and redeem refreshes the plan", () => {
    const page = read("../../pages/ceyo/GiftCardsPage.tsx");
    expect(page).toContain('quotes[plan.id]?.currency === "EGP"');
    expect(page).toContain("invalidateEffectivePlan()");
    expect(page).toContain("Charged in Egyptian pounds (EGP) through Kashier");
  });

  it("discount shows as strikethrough regular price plus percent, no offer text (Dec 23)", () => {
    const settings = read("../../pages/ceyo/CeyoSettings.tsx");
    const sheet = read("../../components/billing/CheckoutSheet.tsx");
    expect(settings).toContain("paywall-discount");
    expect(settings).toContain("<s aria-label=");
    expect(settings).not.toContain("Monthly intro pricing");
    expect(sheet).toContain("cbox-discount");
    expect(sheet).not.toContain("Intro pricing, applied automatically");
    expect(settings).not.toContain("175");
    expect(settings).not.toContain("50% off");
    expect(sheet).not.toContain("50% off");
    // A recorded cancel survives reload.
    expect(settings).toContain('select("cancel_at_period_end")');
  });

  it("badge percent is pair-derived and month-four price shows before payment (Dec 24)", () => {
    const sheet = read("../../components/billing/CheckoutSheet.tsx");
    const box = read("../../components/billing/CheckoutBox.tsx");
    const settings = read("../../pages/ceyo/CeyoSettings.tsx");
    const hook = read("../../hooks/useLocalPlanPrices.ts");
    // No server/USD percent next to an EGP pair anywhere.
    expect(sheet).toContain("discountPercentForPrices(quote.fullAmount, quote.amount)");
    expect(sheet).not.toContain("quote?.discountPercent");
    expect(hook).toContain("discountPercentForPrices(fullMonthly, month)");
    // Explicit month-four amount: Egypt fixed EGP, global regular USD.
    expect(sheet).toContain("egyptPriceOf(tier, \"monthly\")");
    expect(sheet).toContain("from month four");
    expect(sheet).toContain("من الشهر الرابع");
    expect(settings).toContain("${regularMonthly}/month from month four");
    // Disclosure renders before choosing a payment method.
    expect(box).toContain("note?: ReactNode");
    expect(box.indexOf("{note}")).toBeLessThan(box.indexOf("cbox-option"));
  });

  it("mobile landing decor never covers the chat text at 360px (Dec 24)", () => {
    const html = read("../../components/landing/ceyo-landing.html");
    expect(html).toContain(".stage .crew{display:none}");
    expect(html).toContain(".chat{width:calc(100% - 24px)");
  });

  it("Egypt lock v2: checkout/gift fail closed on unconfirmed country, server 503s without a header", () => {
    const sheet = read("../../components/billing/CheckoutSheet.tsx");
    const page = read("../../pages/ceyo/GiftCardsPage.tsx");
    const billing = read("../../routes/api/billing.ts");
    // Display lock + disabled payment on mismatch; timezone never charges.
    expect(sheet).toContain("quoteMismatch");
    expect(sheet).toContain("egyptPriceOf(tier, interval)");
    expect(page).toContain("countryBlocked");
    expect(page).toContain("egyptPriceOf(id, interval)");
    // Server: no silent US fallback for web quote/checkout.
    expect(billing).toContain("class CountryUnconfirmed");
    expect(billing).toContain("requireCountry(request)");
    expect(billing).not.toContain('return "US";\n}');
  });

  it("cancel SQL clears the flag when a later purchase extends the period", () => {
    const sql = read("../../../docs/sql/20261222-attribution-and-cancel.sql");
    expect(sql).toContain("subscriptions_clear_cancel_on_extend");
    expect(sql).toContain("new.cancel_at_period_end := false");
  });
});
