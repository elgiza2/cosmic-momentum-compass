import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Routes, Route } from "react-router-dom";

const mocks = vi.hoisted(() => ({ getSession: vi.fn(), profile: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: { getSession: mocks.getSession },
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mocks.profile }) }) }),
} }));
import { OnboardingGate } from "./OnboardingGate";

// The preview shell is the first-run flow: unfinished setup, a missing
// session or a failed profile read must never replace it with the old
// onboarding page, a skeleton or an error screen — the gate renders its
// children immediately and issues no query at all.
describe("OnboardingGate — children always render", () => {
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it.each([
    ["setup incomplete", { data: { onboarding_completed: false }, error: null }],
    ["setup complete", { data: { onboarding_completed: true }, error: null }],
    ["profile read would fail", { data: null, error: new Error("Unavailable") }],
  ])("renders the shell immediately when %s", (_label, profileResult) => {
    mocks.getSession.mockResolvedValue({ data: { session: { user: { id: "u1" } } }, error: null });
    mocks.profile.mockResolvedValue(profileResult);
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="/" element={<OnboardingGate><div>Workspace loaded</div></OnboardingGate>} />
          <Route path="/onboarding" element={<div>Onboarding page</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("Workspace loaded")).toBeTruthy();
    expect(screen.queryByText("Onboarding page")).toBeNull();
    expect(mocks.getSession).not.toHaveBeenCalled();
    expect(mocks.profile).not.toHaveBeenCalled();
  });
});
