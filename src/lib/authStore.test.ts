import { beforeEach, describe, expect, it, vi } from "vitest";

const session = { access_token: "tok", expires_at: 9999999999, user: { id: "user-1" } };
const mocks = vi.hoisted(() => ({
  onAuthStateChange: vi.fn(),
  getSession: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { onAuthStateChange: mocks.onAuthStateChange, getSession: mocks.getSession } },
}));
vi.mock("@/lib/pageStateCache", () => ({ syncPageStateOwner: vi.fn() }));

import { bootstrapAuth, getAuthState, subscribeAuthEvents, subscribeAuthState } from "./authStore";

describe("authStore session persistence (QA dec26)", () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.onAuthStateChange.mockReset();
    mocks.getSession.mockReset().mockResolvedValue({ data: { session }, error: null });
  });

  it("persists the cached-account hint itself and replays to late subscribers", async () => {
    bootstrapAuth();
    await vi.waitFor(() => expect(getAuthState().resolved).toBe(true));
    expect(getAuthState()).toEqual({ authenticated: true, resolved: true, userId: "user-1" });
    // Written by publish(), not only by App's listener (which can miss INITIAL).
    expect(localStorage.getItem("megsy_last_user_id")).toBe("user-1");

    // Subscribing after resolution replays instead of waiting forever.
    const states: unknown[] = [];
    const offState = subscribeAuthState((s) => states.push(s));
    expect(states).toEqual([{ authenticated: true, resolved: true, userId: "user-1" }]);
    offState();

    const events: unknown[] = [];
    const offEvents = subscribeAuthEvents((event, s) => events.push([event, s?.user?.id]));
    expect(events).toEqual([["INITIAL", "user-1"]]);
    offEvents();
  });
});
