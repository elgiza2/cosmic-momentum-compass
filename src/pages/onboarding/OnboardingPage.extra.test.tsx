import { render, screen } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { describe, expect, it } from "vitest";
import OnboardingPage from "./OnboardingPage";

describe("OnboardingPage (retired)", () => {
  it("redirects to the preview shell home, never the old profile form", async () => {
    render(
      <MemoryRouter initialEntries={["/onboarding"]}>
        <Routes>
          <Route path="/onboarding" element={<OnboardingPage />} />
          <Route path="/" element={<div>Preview shell</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText("Preview shell")).toBeTruthy();
    expect(screen.queryByPlaceholderText("Your name")).toBeNull();
  });
});
