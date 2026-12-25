import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockAuth } = vi.hoisted(() => ({
  mockAuth: { getAuthState: vi.fn(), subscribeAuthState: vi.fn() },
}));
vi.mock("@/lib/authStore", () => mockAuth);
vi.mock("./FirstOpenOnboarding", () => ({
  FirstOpenOnboarding: ({ onLogin }: { onLogin: () => void }) => (
    <button type="button" onClick={onLogin}>Log in or sign up</button>
  ),
}));

import { FIRST_OPEN_AUTH_WAIT_MS, FIRST_OPEN_SEEN_KEY, FirstOpenGate } from "./FirstOpenGate";

type AuthState = { resolved: boolean; authenticated: boolean; userId: string | null };
const guest: AuthState = { resolved: true, authenticated: false, userId: null };
const signedIn: AuthState = { resolved: true, authenticated: true, userId: "u1" };
const unresolved: AuthState = { resolved: false, authenticated: false, userId: null };

describe("FirstOpenGate (shared by both /welcome routers)", () => {
  const replace = vi.fn();
  const assign = vi.fn();
  let locationDescriptor: PropertyDescriptor | undefined;
  let listener: ((s: AuthState) => void) | null;

  const setLocation = (search = "") => {
    locationDescriptor = Object.getOwnPropertyDescriptor(window, "location");
    Object.defineProperty(window, "location", {
      value: { href: `https://web.ceyo.si/welcome${search}`, search, host: "web.ceyo.si", pathname: "/welcome", origin: "https://web.ceyo.si", hash: "", replace, assign },
      configurable: true,
      writable: true,
    });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
    localStorage.clear();
    listener = null;
    mockAuth.getAuthState.mockReturnValue(unresolved);
    mockAuth.subscribeAuthState.mockImplementation((cb: (s: AuthState) => void) => {
      listener = cb;
      return () => { listener = null; };
    });
    setLocation();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    if (locationDescriptor) Object.defineProperty(window, "location", locationDescriptor);
  });

  it("first-visit guest with no cached session sees the first-open slides without waiting", () => {
    render(<FirstOpenGate />);
    expect(screen.getByText("Log in or sign up")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("guest who only saw the old tour (v2) still sees the new first-open once", () => {
    localStorage.setItem("megsy_seen_welcome_v2", "1");
    localStorage.setItem("ceyo.welcome.v1", "1");
    mockAuth.getAuthState.mockReturnValue(guest);
    render(<FirstOpenGate />);
    expect(screen.getByText("Log in or sign up")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("returning guest who finished first-open (v3) goes straight to signup, plan/interval/ref preserved", () => {
    setLocation("?plan=pro&interval=yearly&ref=abc_1&junk=1");
    localStorage.setItem(FIRST_OPEN_SEEN_KEY, "1");
    mockAuth.getAuthState.mockReturnValue(guest);
    render(<FirstOpenGate />);
    expect(replace).toHaveBeenCalledWith(
      "/auth?mode=signup&plan=pro&interval=yearly&ref=abc_1&redirect=%2Fsettings%2Fplans%3Fplan%3Dpro%26interval%3Dyearly",
    );
  });

  it("finishing the slides marks v3 seen and continues to the existing signup page", () => {
    setLocation("?plan=plus&ref=xyz");
    mockAuth.getAuthState.mockReturnValue(guest);
    render(<FirstOpenGate />);
    fireEvent.click(screen.getByText("Log in or sign up"));
    expect(localStorage.getItem(FIRST_OPEN_SEEN_KEY)).toBe("1");
    expect(assign).toHaveBeenCalledWith(
      "/auth?mode=signup&plan=plus&ref=xyz&redirect=%2Fsettings%2Fplans%3Fplan%3Dplus",
    );
  });

  it("signed-in user goes home, or to the chosen plan", () => {
    mockAuth.getAuthState.mockReturnValue(signedIn);
    render(<FirstOpenGate />);
    expect(replace).toHaveBeenCalledWith("/");
    cleanup();
    vi.clearAllMocks();
    setLocation("?plan=ultra&interval=monthly");
    render(<FirstOpenGate />);
    expect(replace).toHaveBeenCalledWith("/settings/plans?plan=ultra&interval=monthly");
  });

  // Regression (Dec 24, 2026): a stale cached session (expired/revoked, but
  // megsy_last_user_id left behind) was treated as signed-in, so /welcome
  // bounced to "/" and the guest was sent to /pricing, whose Start button
  // returned to /welcome — a loop. The gate must wait for the real answer.
  it("stale cached session that resolves signed-out shows first-open, not home", () => {
    localStorage.setItem("megsy_last_user_id", "old-user");
    render(<FirstOpenGate />);
    expect(replace).not.toHaveBeenCalled();
    expect(screen.queryByText("Log in or sign up")).toBeNull();
    act(() => listener?.(guest));
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByText("Log in or sign up")).toBeTruthy();
  });

  it("cached session that resolves signed-in goes home", () => {
    localStorage.setItem("megsy_last_user_id", "u1");
    render(<FirstOpenGate />);
    expect(replace).not.toHaveBeenCalled();
    act(() => listener?.(signedIn));
    expect(replace).toHaveBeenCalledWith("/");
  });

  it("a hung session read falls back to the guest decision instead of blanking", () => {
    vi.useFakeTimers();
    localStorage.setItem("megsy_last_user_id", "old-user");
    localStorage.setItem(FIRST_OPEN_SEEN_KEY, "1");
    render(<FirstOpenGate />);
    expect(replace).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(FIRST_OPEN_AUTH_WAIT_MS); });
    expect(replace).toHaveBeenCalledWith("/auth?mode=signup");
  });

  it("a session landing after the slides opened still goes home", () => {
    render(<FirstOpenGate />);
    expect(screen.getByText("Log in or sign up")).toBeTruthy();
    act(() => listener?.(signedIn));
    expect(replace).toHaveBeenCalledWith("/");
  });
});
