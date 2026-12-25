import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const { mockAuth } = vi.hoisted(() => ({ mockAuth: { getAuthState: vi.fn(), subscribeAuthState: vi.fn() } }));
vi.mock("@/lib/authStore", () => mockAuth);
import { FIRST_OPEN_SEEN_KEY, FirstOpenGate } from "./FirstOpenGate";
type AuthState = { resolved: boolean; authenticated: boolean; userId: string | null };
const guest: AuthState = { resolved: true, authenticated: false, userId: null };
const signedIn: AuthState = { resolved: true, authenticated: true, userId: "u1" };
describe("FirstOpenGate (full-preview.html as-is, real signup wiring)", () => {
  const replace = vi.fn(); const assign = vi.fn();
  let locationDescriptor: PropertyDescriptor | undefined;
  const setLocation = (search = "") => {
    locationDescriptor = Object.getOwnPropertyDescriptor(window, "location");
    Object.defineProperty(window, "location", { value: { href: `https://web.ceyo.si/welcome${search}`, search, host: "web.ceyo.si", pathname: "/welcome", origin: "https://web.ceyo.si", hash: "", replace, assign }, configurable: true, writable: true });
  };
  beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); mockAuth.getAuthState.mockReturnValue(guest); mockAuth.subscribeAuthState.mockImplementation(() => () => undefined); setLocation(); });
  afterEach(() => { cleanup(); if (locationDescriptor) Object.defineProperty(window, "location", locationDescriptor); });
  it("first-visit guest sees full-preview.html untouched, bridged to real signup", () => {
    setLocation("?plan=plus&ref=xyz&utm_source=facebook&fbclid=fb123");
    render(<FirstOpenGate />);
    const frame = screen.getByTitle("Ceyo") as HTMLIFrameElement;
    expect(frame.srcdoc).toContain("<title>Ceyo — Full preview</title>");
    expect(frame.srcdoc).toContain("/auth?mode=signup&plan=plus&ref=xyz&utm_source=facebook&fbclid=fb123");
    expect(frame.srcdoc).toContain(FIRST_OPEN_SEEN_KEY);
    expect(replace).not.toHaveBeenCalled();
  });
  it("returning guest goes straight to real signup, attribution kept", () => {
    setLocation("?plan=pro&interval=yearly&ref=abc_1&utm_campaign=launch&junk=1");
    localStorage.setItem(FIRST_OPEN_SEEN_KEY, "1");
    render(<FirstOpenGate />);
    expect(replace).toHaveBeenCalledWith("/auth?mode=signup&plan=pro&interval=yearly&ref=abc_1&utm_campaign=launch&redirect=%2Fsettings%2Fplans%3Fplan%3Dpro%26interval%3Dyearly");
  });
  it("signed-in user goes home, never sees the preview", () => {
    mockAuth.getAuthState.mockReturnValue(signedIn);
    render(<FirstOpenGate />);
    expect(replace).toHaveBeenCalledWith("/");
    expect(screen.queryByTitle("Ceyo")).toBeNull();
  });
});
