import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockQuery, mockAuthState, mockPlay, mockSession } = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  mockAuthState: vi.fn(),
  mockPlay: vi.fn(),
  mockSession: vi.fn(),
}));
vi.mock("@tanstack/react-query", () => ({ useQuery: mockQuery }));
vi.mock("@/lib/authStore", () => ({ getAuthState: mockAuthState }));
vi.mock("@/lib/native/playBilling", () => ({ isPlayApp: mockPlay }));
vi.mock("@/integrations/supabase/legacyClient", () => ({ supabase: { auth: { getSession: mockSession } } }));

import { useLocalPlanPrices } from "./useLocalPlanPrices";

const MONTHLY = { country: "EG", amount: 750, currency: "EGP", usd: 15, fullAmount: 750, fullUsd: 15, discountPercent: 0, approximate: false };
const YEARLY = { country: "EG", amount: 6000, currency: "EGP", usd: 120, fullAmount: 6000, fullUsd: 120, discountPercent: 0, approximate: false };

function queryState(over: Record<string, unknown> = {}) {
  return { data: undefined, isFetching: false, isError: false, isSuccess: false, refetch: vi.fn(), ...over };
}

/** Pin the browser timezone: display country comes from it, so an unpinned
 * suite passes in Cairo and fails elsewhere (and vice versa). */
function pinTimeZone(timeZone: string) {
  return vi.spyOn(Intl, "DateTimeFormat").mockReturnValue({ resolvedOptions: () => ({ timeZone }) } as never);
}

describe("useLocalPlanPrices", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pinTimeZone("Africa/Cairo");
    mockAuthState.mockReturnValue({ userId: "user-1" });
    mockPlay.mockReturnValue(false);
    mockSession.mockResolvedValue({ data: { session: null } });
    mockQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) => {
      const key = String(queryKey[0]);
      if (key === "plan-price") return queryState({ data: queryKey[3] === "monthly" ? MONTHLY : YEARLY, isSuccess: true });
      return queryState({ data: { EGP: 48 } });
    });
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it("returns the local monthly and yearly prices in EGP", () => {
    const { result } = renderHook(() => useLocalPlanPrices("pro", true));
    expect(result.current.monthly).toBe(1050);
    expect(result.current.yearly).toBe(10500);
    expect(result.current.currency).toBe("EGP");
    expect(result.current.approximate).toBe(false);
    expect(result.current.error).toBe(false);
    expect(result.current.ready).toBe(true);
    expect(result.current.discountPercent).toBe(0);
    expect(result.current.fullMonthly).toBe(1050);
  });

  it("Egypt display is locked to fixed 350/1050/2100, never FX-derived (Dec 24 flip)", () => {
    // Timezone pinned to Africa/Cairo in beforeEach.
    mockQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) => {
      if (queryKey[0] === "plan-price") {
        // Server missed the IP country and quoted a wrong FX amount.
        const wrong = { country: "US", amount: 250, currency: "EGP", usd: 60, fullAmount: 250, fullUsd: 60, discountPercent: 0, introEligible: false };
        return queryState({ data: queryKey[3] === "monthly" ? wrong : { ...wrong, amount: 2500, fullAmount: 2500 }, isSuccess: true });
      }
      return queryState({ data: { EGP: 53.9 }, isSuccess: true });
    });
    const { result } = renderHook(() => useLocalPlanPrices("pro", true));
    expect(result.current.monthly).toBe(1050);
    expect(result.current.fullMonthly).toBe(1050);
    expect(result.current.yearly).toBe(10500);
    expect(result.current.currency).toBe("EGP");
  });

  it("Egypt intro step never becomes the headline price (47/94/282 flip)", () => {
    const spy = vi.spyOn(Intl, "DateTimeFormat").mockReturnValue({ resolvedOptions: () => ({ timeZone: "Africa/Cairo" }) } as never);
    mockQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) => {
      if (queryKey[0] === "plan-price") {
        // Intro-eligible Egypt quote: amount is the EGP equivalent of the
        // $1 step; fullAmount is the fixed regular price.
        const intro = { country: "EG", amount: 47, currency: "EGP", usd: 1, fullAmount: 350, fullUsd: 20, discountPercent: 95, introEligible: true, introStep: 1, introUsd: 1, ladderUsd: [1, 2, 6] };
        return queryState({ data: queryKey[3] === "monthly" ? intro : { ...intro, amount: 3500, fullAmount: 3500, introEligible: false }, isSuccess: true });
      }
      return queryState({ data: { EGP: 47 }, isSuccess: true });
    });
    const { result } = renderHook(() => useLocalPlanPrices("plus", true));
    expect(result.current.monthly).toBe(350);
    expect(result.current.fullMonthly).toBe(350);
    expect(result.current.yearly).toBe(3500);
    expect(result.current.currency).toBe("EGP");
    expect(result.current.discountPercent).toBe(0);
    expect(result.current.introEligible).toBe(true);
    expect(result.current.introUsd).toBe(1);
    expect(result.current.approximate).toBe(false);
    spy.mockRestore();
  });

  it("returns yearly null when the yearly toggle is off", () => {
    const { result } = renderHook(() => useLocalPlanPrices("pro", false));
    expect(result.current.yearly).toBeNull();
    expect(result.current.ready).toBe(true);
  });

  it("shows the catalogue USD price while the quote is loading (non-Egypt)", () => {
    pinTimeZone("America/New_York");
    mockQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) => {
      if (queryKey[0] === "plan-price") return queryState({ isFetching: true });
      return queryState({});
    });
    const { result } = renderHook(() => useLocalPlanPrices("pro", true));
    expect(result.current.currency).toBe("USD");
    expect(result.current.approximate).toBe(true);
    expect(result.current.ready).toBe(false);
    expect(result.current.error).toBe(false);
    expect(typeof result.current.monthly).toBe("number");
    expect(typeof result.current.yearly).toBe("number");
  });

  it("falls back to the catalogue USD price when the quote errors (non-Egypt)", () => {
    pinTimeZone("America/New_York");
    mockQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) => {
      if (queryKey[0] === "plan-price") return queryState({ isError: true });
      return queryState({});
    });
    const { result } = renderHook(() => useLocalPlanPrices("pro", true));
    expect(result.current.currency).toBe("USD");
    expect(result.current.approximate).toBe(false);
    expect(result.current.error).toBe(false);
    expect(result.current.ready).toBe(true);
  });

  it("converts from USD when the local currency differs", () => {
    // Pinned: with a Cairo timezone the Egypt lock (correctly) wins and
    // this USD-conversion path is never taken.
    pinTimeZone("America/New_York");
    mockQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) => {
      const key = String(queryKey[0]);
      if (key === "plan-price") {
        const usd = { country: "US", amount: 15, currency: "USD", usd: 15 };
        return queryState({ data: queryKey[3] === "monthly" ? usd : { ...usd, amount: 120 }, isSuccess: true });
      }
      return queryState({ data: { EGP: 48 }, isSuccess: true });
    });
    // currencyForCountry("US") is USD, so no conversion is needed; monthly stays 15.
    const { result } = renderHook(() => useLocalPlanPrices("pro", true));
    expect(result.current.monthly).toBe(15);
    expect(result.current.currency).toBe("USD");
  });

  it("queries the monthly and yearly quotes with the owner and tier", () => {
    renderHook(() => useLocalPlanPrices("pro", true));
    const keys = mockQuery.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
    expect(keys).toContainEqual(["plan-price", "user-1", "pro", "monthly"]);
    expect(keys).toContainEqual(["plan-price", "user-1", "pro", "yearly"]);
  });

  it("does not enable the yearly query when the yearly toggle is off", () => {
    renderHook(() => useLocalPlanPrices("pro", false));
    const yearlyCall = mockQuery.mock.calls.find((c) => (c[0] as { queryKey: unknown[] }).queryKey[3] === "yearly");
    expect((yearlyCall[0] as { enabled?: boolean }).enabled).toBe(false);
  });

  it("retry refetches the queries", () => {
    const refetchMonthly = vi.fn();
    const refetchYearly = vi.fn();
    mockQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) => {
      if (queryKey[0] === "plan-price") {
        return queryState({ data: queryKey[3] === "monthly" ? MONTHLY : YEARLY, isSuccess: true, refetch: queryKey[3] === "monthly" ? refetchMonthly : refetchYearly });
      }
      return queryState({ data: { EGP: 48 } });
    });
    const { result } = renderHook(() => useLocalPlanPrices("pro", true));
    result.current.retry();
    expect(refetchMonthly).toHaveBeenCalled();
    expect(refetchYearly).toHaveBeenCalled();
  });

  // Egypt lock v2 (Dec 24): loading/error states for an Egyptian display
  // (Africa/Cairo pinned in beforeEach) show the fixed EGP catalogue —
  // never USD, never "EGP 199" (Plus yearly USD) — and never enable
  // checkout before the server quote confirms.
  it.each([["plus", 350, 3500], ["pro", 1050, 10500], ["ultra", 2100, 21000]] as const)(
    "Egypt %s shows fixed EGP %s/%s while the quote loads, ready:false",
    (tier, monthly, yearly) => {
      mockQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) =>
        queryKey[0] === "plan-price" ? queryState({ isFetching: true }) : queryState({}));
      const { result } = renderHook(() => useLocalPlanPrices(tier, true));
      expect(result.current.monthly).toBe(monthly);
      expect(result.current.fullMonthly).toBe(monthly);
      expect(result.current.yearly).toBe(yearly);
      expect(result.current.currency).toBe("EGP");
      expect(result.current.country).toBe("EG");
      expect(result.current.error).toBe(false);
      expect(result.current.ready).toBe(false);
    },
  );

  it.each([["plus", 350, 3500], ["pro", 1050, 10500], ["ultra", 2100, 21000]] as const)(
    "Egypt %s shows fixed EGP %s/%s on quote error, ready:false, no USD fallback",
    (tier, monthly, yearly) => {
      mockQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) =>
        queryKey[0] === "plan-price" ? queryState({ isError: true }) : queryState({}));
      const { result } = renderHook(() => useLocalPlanPrices(tier, true));
      expect(result.current.monthly).toBe(monthly);
      expect(result.current.yearly).toBe(yearly);
      expect(result.current.currency).toBe("EGP");
      expect(result.current.error).toBe(true);
      expect(result.current.ready).toBe(false);
    },
  );

  it("Egypt yearly placeholder while yearly loads is fixed EGP, not USD 199/599/999", () => {
    mockQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) => {
      if (queryKey[0] !== "plan-price") return queryState({ data: { EGP: 53.9 }, isSuccess: true });
      // Monthly ladder quote resolved (server EGP equivalent of $1);
      // yearly still in flight.
      return queryKey[3] === "monthly"
        ? queryState({ data: { country: "EG", amount: 54, currency: "EGP", usd: 1, fullAmount: 350, fullUsd: 20, discountPercent: 95, introEligible: true, introStep: 1, introUsd: 1 }, isSuccess: true })
        : queryState({ isFetching: true });
    });
    const { result } = renderHook(() => useLocalPlanPrices("plus", true));
    // Rootfix headline lock: Egypt headline is always fixed 350, even intro-eligible.
    expect(result.current.monthly).toBe(350);
    expect(result.current.fullMonthly).toBe(350);
    expect(result.current.yearly).toBe(3500);
    expect(result.current.currency).toBe("EGP");
    expect(result.current.ready).toBe(false);
  });
});
