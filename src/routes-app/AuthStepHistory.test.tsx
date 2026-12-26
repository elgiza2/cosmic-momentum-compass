import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AuthStepHistory } from "./AuthStepHistory";

/** Mimics the untouched phone signup DOM (MobileAuthIntro classes/text). */
function FakeAuth() {
  const [step, setStep] = useState<"intro" | "email" | "password">("intro");
  const [email, setEmail] = useState("");
  return (
    <main className="megsy-auth-screen megsy-auth-entry">
      {step !== "intro" && (
        <button type="button" className="megsy-auth-back" aria-label="Back"
          onClick={() => setStep(step === "password" ? "email" : "intro")} />
      )}
      {step === "intro" ? (
        <>
          <button type="button">Continue with Google</button>
          <button type="button" onClick={() => setStep("email")}>Continue with email</button>
        </>
      ) : (
        <form className="megsy-auth-form" onSubmit={(e) => e.preventDefault()}>
          {step === "email"
            ? <input key="email" type="email" aria-label="Email address" value={email} onChange={(e) => setEmail(e.target.value)} />
            : <input key="password" type="password" aria-label="Password" />}
          {step === "email" && <button type="button" onClick={() => setStep("password")}>Continue</button>}
        </form>
      )}
    </main>
  );
}

beforeEach(() => {
  sessionStorage.clear();
  window.history.replaceState({ idx: 0 }, "", "/auth?mode=signup");
});
afterEach(() => cleanup());

describe("AuthStepHistory (wrapper around untouched AuthPage)", () => {
  it("pushes ?step=email so system back returns to the choices, not out of the app", async () => {
    render(<AuthStepHistory><FakeAuth /></AuthStepHistory>);
    fireEvent.click(screen.getByRole("button", { name: "Continue with email" }));
    await waitFor(() => expect(window.location.search).toContain("step=email"));
    expect(screen.getByLabelText("Email address")).toBeTruthy();

    window.history.back();
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue with Google" })).toBeTruthy());
    expect(window.location.search).not.toContain("step=email");
  });

  it("in-app back consumes the pushed entry instead of leaving a stale step", async () => {
    render(<AuthStepHistory><FakeAuth /></AuthStepHistory>);
    fireEvent.click(screen.getByRole("button", { name: "Continue with email" }));
    await waitFor(() => expect(window.location.search).toContain("step=email"));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue with Google" })).toBeTruthy());
    await waitFor(() => expect(window.location.search).not.toContain("step="));
  });

  it("reload on ?step=email re-opens the email step with the typed email", async () => {
    sessionStorage.setItem("ceyo-auth-email-draft", "hamza@example.com");
    window.history.replaceState({ idx: 1, ceyoAuthStep: "email" }, "", "/auth?mode=signup&step=email");
    render(<AuthStepHistory><FakeAuth /></AuthStepHistory>);
    const input = await screen.findByLabelText("Email address") as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe("hamza@example.com"));
    expect(window.location.search).toContain("step=email");
  });

  it("password step gets its own entry; back returns to email", async () => {
    render(<AuthStepHistory><FakeAuth /></AuthStepHistory>);
    fireEvent.click(screen.getByRole("button", { name: "Continue with email" }));
    await waitFor(() => expect(window.location.search).toContain("step=email"));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(window.location.search).toContain("step=password"));
    window.history.back();
    await waitFor(() => expect(screen.getByLabelText("Email address")).toBeTruthy());
    expect(window.location.search).toContain("step=email");
  });
});
