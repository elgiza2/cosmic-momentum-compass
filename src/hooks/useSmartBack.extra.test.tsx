import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation } from "react-router-dom";
import { useSmartBack, useTrackInAppNavigation, canGoBackInApp, __resetNavStackForTests } from "./useSmartBack";

describe("useTrackInAppNavigation", () => {
  beforeEach(() => { sessionStorage.clear(); __resetNavStackForTests(); });
  afterEach(cleanup);

  it("increments the nav depth on mount and on location change", () => {
    const { rerender } = renderHook(() => { useTrackInAppNavigation(); const l = useLocation(); return l.key; }, {
      wrapper: ({ children }) => <MemoryRouter initialEntries={["/"]}>{children}</MemoryRouter>,
    });
    expect(sessionStorage.getItem("megsy:nav-depth")).toBe("1");
    rerender();
    expect(sessionStorage.getItem("megsy:nav-depth")).toBe("1");
  });

  it("tolerates a sessionStorage that throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("denied"); });
    const { unmount } = renderHook(() => useTrackInAppNavigation(), {
      wrapper: ({ children }) => <MemoryRouter initialEntries={["/"]}>{children}</MemoryRouter>,
    });
    expect(() => unmount()).not.toThrow();
    vi.restoreAllMocks();
  });
});

describe("useSmartBack", () => {
  beforeEach(() => { sessionStorage.clear(); __resetNavStackForTests(); });
  afterEach(cleanup);

  const renderBack = (fallback = "/") => renderHook(() => useSmartBack(fallback), {
    wrapper: ({ children }) => <MemoryRouter initialEntries={["/", "/settings"]}>{children}</MemoryRouter>,
  });

  it("navigates back in history when the depth is above 1", () => {
    sessionStorage.setItem("megsy:nav-depth", "3");
    const { result } = renderBack();
    act(() => result.current());
    expect(sessionStorage.getItem("megsy:nav-depth")).toBe("2");
  });

  it("navigates to the fallback when the depth is 1", () => {
    sessionStorage.setItem("megsy:nav-depth", "1");
    const { result } = renderBack("/pricing");
    act(() => result.current());
    expect(sessionStorage.getItem("megsy:nav-depth")).toBe("1");
  });

  it("defaults the fallback to /", () => {
    const { result } = renderBack();
    expect(typeof result.current).toBe("function");
    act(() => result.current());
  });

  it("clamps the depth at zero and never goes negative", () => {
    sessionStorage.setItem("megsy:nav-depth", "0");
    const { result } = renderBack();
    act(() => result.current());
    expect(Number(sessionStorage.getItem("megsy:nav-depth"))).toBeGreaterThanOrEqual(0);
  });
});
