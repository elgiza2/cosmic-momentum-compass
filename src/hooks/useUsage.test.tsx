import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { mockLoad, mockAuthState } = vi.hoisted(() => ({
  mockLoad: vi.fn(),
  mockAuthState: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/ceyo/usage.functions", () => ({ getUsageStatus: mockLoad }));
vi.mock("@/lib/authStore", () => ({ getAuthState: mockAuthState, subscribeAuthState: () => () => {} }));

import { useUsage } from "./useUsage";

const STATUS = {
  plan: "pro", isPaid: true, hasAccess: true, trialActive: false, trialEndsAt: null,
  trialUsed: true, tokensToday: 100, tokenLimit: 1000,
  allowanceUsd: 10, spentUsd: 2.5, remainingUsd: 7.5, stepUsd: 0.01,
};

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

describe("useUsage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLoad.mockResolvedValue(STATUS);
    mockAuthState.mockReturnValue({ userId: "user-1" });
  });
  afterEach(cleanup);

  it("loads the usage status and derives percent, plan and exhausted", async () => {
    const { result } = renderHook(() => useUsage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(STATUS);
    expect(result.current.percent).toBe(25);
    expect(result.current.plan).toBe("pro");
    expect(result.current.exhausted).toBe(false);
  });

  it("reports exhausted when access is gone", async () => {
    mockLoad.mockResolvedValue({ ...STATUS, hasAccess: false, plan: "free" });
    const { result } = renderHook(() => useUsage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.exhausted).toBe(true);
    expect(result.current.plan).toBe("free");
  });

  it("reports 100 percent when the allowance is zero", async () => {
    mockLoad.mockResolvedValue({ ...STATUS, allowanceUsd: 0, spentUsd: 5 });
    const { result } = renderHook(() => useUsage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.percent).toBe(100);
  });

  it("does not query when there is no signed-in owner", async () => {
    mockAuthState.mockReturnValue({ userId: null });
    const { result } = renderHook(() => useUsage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(mockLoad).not.toHaveBeenCalled();
    expect(result.current.percent).toBeNull();
    expect(result.current.plan).toBe("free");
    expect(result.current.exhausted).toBe(false);
  });

  it("surfaces the query error", async () => {
    mockLoad.mockRejectedValue(new Error("usage down"));
    const { result } = renderHook(() => useUsage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.percent).toBeNull();
  });
});
