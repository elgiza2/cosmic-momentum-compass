import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: { getUser: async () => ({ data: { user: { id: "u1" } }, error: null }) },
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { display_name: "", avatar_url: null, onboarding_completed: false, age: null }, error: null }) }) }) }),
} }));
import OnboardingPage from "./OnboardingPage";
describe("OnboardingPage post-signup", () => {
  it("shows welcome slide after signup", async () => {
    render(<MemoryRouter><OnboardingPage /></MemoryRouter>);
    expect(await screen.findByText("Welcome to Ceyo")).toBeTruthy();
  });
});
