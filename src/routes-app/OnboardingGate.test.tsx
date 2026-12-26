import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getSession: vi.fn(), profile: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: { getSession: mocks.getSession },
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mocks.profile }) }) }),
} }));
import { OnboardingGate } from "./OnboardingGate";

describe("OnboardingGate — non-blocking", () => {
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it("renders children immediately, with no session/profile query", () => {
    render(<OnboardingGate><div>Workspace loaded</div></OnboardingGate>);
    expect(screen.getByText("Workspace loaded")).toBeTruthy();
    expect(screen.queryByRole("status", { name: "Preparing workspace" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(mocks.getSession).not.toHaveBeenCalled();
    expect(mocks.profile).not.toHaveBeenCalled();
  });
});
