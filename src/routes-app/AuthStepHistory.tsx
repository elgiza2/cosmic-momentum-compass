import { useEffect, useRef } from "react";

/**
 * History/URL state around the untouched signup page (Hamza's order:
 * AuthPage.tsx itself does not change). Dec 26, 2026 phone audit:
 * "Continue with email" changed only internal state, so Android/browser
 * back from the email step exited the app and a reload lost the step.
 *
 * This wrapper observes the phone auth DOM (entry buttons → email form →
 * password form), mirrors each step into ?step=email|password with a real
 * history entry, and translates system back/forward into the page's own
 * back/email buttons. On reload with ?step=email it re-opens the email
 * step and restores the typed email (sessionStorage, this tab only;
 * cleared when the auth page unmounts after sign-in/navigation).
 * Desktop markup has no .megsy-auth-form, so it is left alone.
 */
type AuthStep = "intro" | "email" | "password" | "other";

const EMAIL_DRAFT_KEY = "ceyo-auth-email-draft";
const EMAIL_BUTTON_TEXT = ["Continue with email", "التسجيل بالبريد الإلكتروني"];

function detectStep(root: HTMLElement): AuthStep {
  const form = root.querySelector(".megsy-auth-form");
  if (form) {
    if (form.querySelector('input[type="password"]')) return "password";
    if (form.querySelector('input[type="email"]')) return "email";
    return "other";
  }
  if (root.querySelector(".megsy-auth-entry")) return "intro";
  return "other";
}

function urlStep(): AuthStep {
  const step = new URLSearchParams(window.location.search).get("step");
  return step === "email" || step === "password" ? step : "intro";
}

function writeUrlStep(step: AuthStep, mode: "push" | "replace") {
  const url = new URL(window.location.href);
  if (step === "intro" || step === "other") url.searchParams.delete("step");
  else url.searchParams.set("step", step);
  const state = (window.history.state ?? {}) as Record<string, unknown>;
  const idx = typeof state.idx === "number" ? state.idx : 0;
  const next = { ...state, ceyoAuthStep: step, idx: mode === "push" ? idx + 1 : idx };
  if (mode === "push") window.history.pushState(next, "", url);
  else window.history.replaceState(next, "", url);
}

function fillEmail(root: HTMLElement) {
  let draft = "";
  try { draft = sessionStorage.getItem(EMAIL_DRAFT_KEY) ?? ""; } catch { /* private mode */ }
  if (!draft) return;
  const input = root.querySelector<HTMLInputElement>('.megsy-auth-form input[type="email"]');
  if (!input || input.value) return;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, draft);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export function AuthStepHistory({ children }: { children: React.ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let current: AuthStep = "other";
    let suppressUntil = 0;
    let expectedPop: AuthStep | null = null;
    let disposed = false;

    const clickEmail = () => {
      const btn = [...root.querySelectorAll<HTMLButtonElement>("button")]
        .find((b) => EMAIL_BUTTON_TEXT.some((t) => b.textContent?.includes(t)));
      btn?.click();
    };
    const clickBack = () => {
      root.querySelector<HTMLButtonElement>(".megsy-auth-back:not([disabled]), .ceyo-auth-back:not([disabled])")?.click();
    };

    const onStep = (next: AuthStep) => {
      if (next === current) return;
      const prev = current;
      current = next;
      if (next === "email") fillEmail(root);
      if (Date.now() < suppressUntil) return; // popstate/in-app-back already moved the URL
      if (prev === "other" && next === "intro" && urlStep() === "intro") return;
      if ((next === "email" || next === "password") && urlStep() !== next) {
        // Forward step: a real history entry so system back returns here.
        writeUrlStep(next, "push");
      } else if (next === "intro" || (prev === "password" && next === "email")) {
        // In-app back: consume the entry we pushed instead of leaving a
        // stale ?step= that system back would land on again.
        if (urlStep() !== next && (window.history.state as { ceyoAuthStep?: string } | null)?.ceyoAuthStep) {
          suppressUntil = Date.now() + 1000;
          expectedPop = next;
          window.history.back();
        } else if (urlStep() !== next) {
          writeUrlStep(next, "replace");
        }
      }
    };

    const check = () => { if (!disposed) onStep(detectStep(root)); };
    const observer = new MutationObserver(check);
    observer.observe(root, { childList: true, subtree: true });

    const onInput = (e: Event) => {
      const t = e.target as HTMLInputElement;
      if (t?.type === "email" && t.closest(".megsy-auth-form")) {
        try { sessionStorage.setItem(EMAIL_DRAFT_KEY, t.value); } catch { /* ignore */ }
      }
    };
    root.addEventListener("input", onInput);

    const onPopState = () => {
      if (expectedPop) {
        // Our own in-app-back history.back(): align the popped entry
        // with the screen already showing, do not replay a click.
        const want = expectedPop;
        expectedPop = null;
        if (urlStep() !== want) writeUrlStep(want, "replace");
        current = detectStep(root);
        return;
      }
      const target = urlStep();
      const here = detectStep(root);
      current = here;
      if (target === here) return;
      suppressUntil = Date.now() + 1000;
      if ((target === "email" || target === "password") && here === "intro") {
        clickEmail(); // forward / reload-restore into the email step
      } else if (target === "email" && here === "password") {
        clickBack();
      } else if (target === "intro" && here !== "intro") {
        clickBack();
      } else if (target === "password" && here === "email") {
        // Forward into password cannot be replayed without submitting
        // the email lookup again; stay on the email step honestly.
        writeUrlStep("email", "replace");
      }
    };
    window.addEventListener("popstate", onPopState);

    // Initial mount: reload on ?step=email|password re-opens the email
    // step (password itself is never persisted or replayed).
    const raf = requestAnimationFrame(() => {
      check();
      if (urlStep() !== "intro" && detectStep(root) === "intro") {
        suppressUntil = Date.now() + 1000;
        clickEmail();
      }
    });

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      root.removeEventListener("input", onInput);
      window.removeEventListener("popstate", onPopState);
      try { sessionStorage.removeItem(EMAIL_DRAFT_KEY); } catch { /* ignore */ }
    };
  }, []);

  return <div ref={rootRef}>{children}</div>;
}
