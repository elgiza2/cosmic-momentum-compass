import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ signOut: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { signOut: mocks.signOut } },
}));

import { clearAccountLocalState, signOutEverywhere } from "./signOutEverywhere";

describe("signOutEverywhere", () => {
  let replace: ReturnType<typeof vi.fn>;
  let locationDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    mocks.signOut.mockResolvedValue({ error: null });
    replace = vi.fn();
    locationDescriptor = Object.getOwnPropertyDescriptor(window, "location");
    const loc = window.location;
    Object.defineProperty(window, "location", {
      value: { href: loc.href, search: loc.search, host: loc.host, hostname: loc.hostname, pathname: loc.pathname, origin: loc.origin, hash: loc.hash, replace },
      configurable: true,
      writable: true,
    });
  });
  afterEach(() => {
    if (locationDescriptor) Object.defineProperty(window, "location", locationDescriptor);
  });

  it("clears account-bound local state and keeps device preferences", async () => {
    for (const key of [
      "sb-proj-auth-token", "supabase.auth.token", "megsy_last_user_id",
      "megsy_cache_user-1:chats", "megsy_conv_cache_x", "ceyo_my_profile_v1",
      "megsy:active-account", "ceyo_pp_cache_v1:user-1:t1", "ceyo:page-state:v1:user-1:/",
      "megsy:pagesnap:v1:/", "ceyo-native-google", "ceyo_ref", "ceyo_anon_id", "ceyoPreviewV20",
    ]) localStorage.setItem(key, "x");
    localStorage.setItem("ceyo_language", "ar-eg");
    localStorage.setItem("theme", "dark");

    await signOutEverywhere("/auth");

    expect(mocks.signOut).toHaveBeenCalledTimes(2);
    expect(mocks.signOut).toHaveBeenLastCalledWith({ scope: "local" });
    expect(localStorage.length).toBe(2);
    expect(localStorage.getItem("ceyo_language")).toBe("ar-eg");
    expect(localStorage.getItem("theme")).toBe("dark");
    expect(sessionStorage.getItem("ceyo_telegram_signed_out")).toBe("1");
    expect(replace).toHaveBeenCalledWith("/auth");
  });

  it("still clears local state when the provider session is already gone", async () => {
    mocks.signOut.mockRejectedValue(new Error("Auth session missing"));
    localStorage.setItem("megsy_last_user_id", "user-1");
    await signOutEverywhere("/auth?mode=signup");
    expect(localStorage.getItem("megsy_last_user_id")).toBeNull();
    expect(replace).toHaveBeenCalledWith("/auth?mode=signup");
  });

  it("never hard-navigates to an external redirect", async () => {
    await signOutEverywhere("https://evil.example/phish");
    expect(replace).toHaveBeenCalledWith("/auth");
  });

  it("clearAccountLocalState is safe with empty storage", () => {
    expect(() => clearAccountLocalState()).not.toThrow();
  });
});
