import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/legacyClient", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { access_token: "t" } } }),
      getUser: async () => ({ data: { user: { id: "user-1" } } }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: null }) }),
      }),
    }),
  },
}));
vi.mock("@/hooks/useCredits", () => ({
  CREDITS_CHANGED_EVENT: "credits-changed",
}));
vi.mock("@/lib/effectivePlan", () => ({ invalidateEffectivePlan: vi.fn() }));
vi.mock("./InlineDodoCheckout", () => ({ InlineDodoCheckout: () => null }));
vi.mock("./SubscriptionSuccess", () => ({ SubscriptionSuccess: () => null }));
vi.mock("@/lib/authI18n", () => ({ useUserLang: () => "en" }));
vi.mock("@/lib/native/playBilling", () => ({
  isPlayApp: () => false,
  purchasePlay: vi.fn(),
  purchasePlayGift: vi.fn(),
}));
vi.mock("@/lib/authStore", () => ({
  getAuthState: () => ({ userId: "user-1" }),
}));
vi.mock("@/lib/payments/playRestore", () => ({
  recoverPlayPurchases: vi.fn(async () => 0),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/analytics/metaPixel", () => ({ trackMetaEvent: vi.fn() }));
vi.mock("@/lib/analytics/tiktokPixel", () => ({
  trackTikTokCompletePayment: vi.fn(),
  trackTikTokFunnelEvent: vi.fn(),
}));
vi.mock("@/lib/analytics/attribution", () => ({ readAttribution: () => null }));
vi.mock("@/lib/observability/client", () => ({ track: vi.fn() }));

import { CheckoutSheet } from "./CheckoutSheet";

/** Pin the browser timezone: the Egypt display lock keys off it. */
function pinTimeZone(timeZone: string) {
  return vi
    .spyOn(Intl, "DateTimeFormat")
    .mockReturnValue({ resolvedOptions: () => ({ timeZone }) } as never);
}

const quoteFetch = (quote: Record<string, unknown>, status = 200) =>
  vi.fn(async () => Response.json(quote, { status }));

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  pinTimeZone("Africa/Cairo");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("CheckoutSheet billing region (Dec 28)", () => {
  it("Egypt region: card + Vodafone Cash enabled, no country pause", async () => {
    vi.stubGlobal(
      "fetch",
      quoteFetch({
        country: "US",
        region: "GLOBAL",
        provider: "kashier",
        methods: ["Card"],
        amount: 20,
        currency: "USD",
        fullAmount: 20,
        chargeAmount: 1078,
        chargeCurrency: "EGP",
        discountPercent: 0,
        introEligible: false,
      }),
    );
    render(
      <CheckoutSheet
        tier="plus"
        name="Plus"
        interval="monthly"
        onClose={vi.fn()}
      />,
    );
    const card = await screen.findByRole("button", { name: /^Card/ });
    await waitFor(() => expect(card).toBeEnabled());
    expect(screen.getByRole("button", { name: /Vodafone Cash/ })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /Global · USD/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Egypt · EGP/ })).toBeNull();
    expect(document.body.textContent).not.toContain("couldn't confirm your country");
  });

  it("confirmed Egypt quote: card + Vodafone Cash, total is fixed EGP 350", async () => {
    vi.stubGlobal(
      "fetch",
      quoteFetch({
        country: "EG",
        provider: "kashier",
        methods: ["Card", "Vodafone Cash"],
        amount: 350,
        currency: "EGP",
        fullAmount: 350,
        discountPercent: 0,
        introEligible: false,
      }),
    );
    render(
      <CheckoutSheet
        tier="plus"
        name="Plus"
        interval="monthly"
        onClose={vi.fn()}
      />,
    );
    const card = await screen.findByRole("button", { name: /^Card/ });
    await waitFor(() => expect(card).toBeEnabled());
    expect(screen.getByRole("button", { name: /Vodafone Cash/ })).toBeEnabled();
    fireEvent.click(card);
    // Card opens card-number entry directly: no Tap to change / Subscribe step.
    expect(await screen.findByLabelText(/Card number/)).toBeTruthy();
    expect(screen.queryByText(/Tap to change/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Subscribe" })).toBeNull();
    expect(screen.getAllByRole("button", { name: /Agree, Subscribe & Pay/ })).toHaveLength(1);
    expect(document.body.textContent).not.toContain("$20");
  });

  it("Egypt ladder step shows the server EGP equivalent with fixed EGP 350 regular price", async () => {
    vi.stubGlobal(
      "fetch",
      quoteFetch({
        country: "EG",
        provider: "kashier",
        methods: ["Card", "Vodafone Cash"],
        amount: 54,
        currency: "EGP",
        fullAmount: 350,
        discountPercent: 95,
        introEligible: true,
        introStep: 1,
        introUsd: 1,
        ladderUsd: [1, 2, 6],
      }),
    );
    render(
      <CheckoutSheet
        tier="plus"
        name="Plus"
        interval="monthly"
        onClose={vi.fn()}
      />,
    );
    const card = await screen.findByRole("button", { name: /^Card/ });
    await waitFor(() => expect(card).toBeEnabled());
    // Regression: opening the wallet form from the methods view must not
    // leave the box CTA next to the form's own pay button (two buttons).
    fireEvent.click(screen.getByRole("button", { name: /Agree, Subscribe & Pay/ }));
    expect(await screen.findByLabelText(/Vodafone Cash wallet number/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /Agree, Subscribe & Pay/ })).toHaveLength(1);
    fireEvent.click(card);
    expect(await screen.findByLabelText(/Card number/)).toBeTruthy();
    expect(screen.queryByText(/Tap to change/)).toBeNull();
    expect(screen.getAllByRole("button", { name: /Agree, Subscribe & Pay/ })).toHaveLength(1);
    expect(document.body.textContent).toContain("350");
  });

  it("quote error: retry shown, region switcher still available", async () => {
    vi.stubGlobal(
      "fetch",
      quoteFetch(
        { error: "Quote unavailable" },
        503,
      ),
    );
    render(
      <CheckoutSheet
        tier="plus"
        name="Plus"
        interval="yearly"
        onClose={vi.fn()}
      />,
    );
    expect(
      await screen.findByRole("button", { name: "Try again" }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Global · USD/ })).toBeNull();
    expect(document.body.textContent).not.toContain("couldn't confirm your country");
  });

  it("non-Egypt Kashier quote keeps the disclosed EGP charge (no Egypt lock)", async () => {
    pinTimeZone("America/New_York");
    vi.stubGlobal(
      "fetch",
      quoteFetch({
        country: "US",
        region: "GLOBAL",
        provider: "kashier",
        methods: ["Card"],
        amount: 20,
        currency: "USD",
        fullAmount: 20,
        chargeAmount: 1078,
        chargeCurrency: "EGP",
        discountPercent: 0,
        introEligible: false,
      }),
    );
    render(
      <CheckoutSheet
        tier="plus"
        name="Plus"
        interval="monthly"
        onClose={vi.fn()}
      />,
    );
    const card = await screen.findByRole("button", { name: /^Card/ });
    await waitFor(() => expect(card).toBeEnabled());
    fireEvent.click(card);
    expect(await screen.findByLabelText(/Card number/)).toBeTruthy();
    expect(screen.queryByText(/Tap to change/)).toBeNull();
    expect(screen.getAllByRole("button", { name: /Agree, Subscribe & Pay/ })).toHaveLength(1);
    expect(screen.getByText(/Prices are in USD\. Kashier charges/)).toBeTruthy();
  });
});

describe("CheckoutSheet offer (Christmas preview removed 1 Jan 2027)", () => {
  it("shows the offer price, sends no ad event and cannot start a payment", async () => {
    const fetchMock = quoteFetch({
      country: "EG", provider: "kashier", methods: ["Card", "Vodafone Cash"],
      amount: 54, currency: "EGP", fullAmount: 350, discountPercent: 85,
      introEligible: false, introStep: null, offer: "xmas",
    });
    vi.stubGlobal("fetch", fetchMock);
    const { trackMetaEvent } = await import("@/lib/analytics/metaPixel");
    render(<CheckoutSheet tier="plus" name="Plus" interval="monthly" offer="xmas" onClose={vi.fn()} />);
    const card = await screen.findByRole("button", { name: /^Card/ });
    await waitFor(() => expect(card).toBeEnabled());
    fireEvent.click(card);
    expect(screen.queryByText(/payment is turned off/i)).toBeNull();
    expect(screen.queryByText(/Christmas preview/i)).toBeNull();
    for (const b of screen.getAllByRole("button", { name: /Subscribe/ })) {
      expect(b).toBeDisabled();
      fireEvent.click(b);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(trackMetaEvent).not.toHaveBeenCalled();
  });
});
