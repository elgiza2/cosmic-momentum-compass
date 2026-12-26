import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import CookieConsentBanner from "./CookieConsentBanner";
import {
  ANALYTICS_CONSENT_KEY,
  COOKIE_CHOICE_KEY,
} from "@/lib/analytics/consent";

beforeEach(() => {
  localStorage.clear();
  document.documentElement.lang = "en";
});

afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).MegsyAndroid;
});

describe("CookieConsentBanner", () => {
  it("shows accept/reject and a cookies link before any choice", () => {
    render(<CookieConsentBanner />);
    expect(screen.getByRole("button", { name: "Accept" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reject" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Cookies & Local Storage" })).toHaveAttribute(
      "href",
      "/cookies",
    );
  });

  it("reserves its height so it cannot cover the auth buttons, and releases it on choice", () => {
    render(<CookieConsentBanner />);
    // jsdom offsetHeight is 0, so the reserved var is the 28px offset+gap;
    // in a real browser it is banner height + 28px.
    expect(document.documentElement.style.getPropertyValue("--ceyo-cookie-banner-h")).toBe("28px");
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(document.documentElement.style.getPropertyValue("--ceyo-cookie-banner-h")).toBe("");
  });

  it("accept stores consent and hides the banner", () => {
    render(<CookieConsentBanner />);
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(localStorage.getItem(COOKIE_CHOICE_KEY)).toBe("true");
    expect(localStorage.getItem(ANALYTICS_CONSENT_KEY)).toBe("granted");
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
  });

  it("reject stores refusal and hides the banner", () => {
    render(<CookieConsentBanner />);
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(localStorage.getItem(COOKIE_CHOICE_KEY)).toBe("false");
    expect(localStorage.getItem(ANALYTICS_CONSENT_KEY)).toBe("denied");
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
  });

  it("stays hidden once a choice is stored", () => {
    localStorage.setItem(COOKIE_CHOICE_KEY, "true");
    render(<CookieConsentBanner />);
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
  });

  it("stays hidden inside the Android app WebView", () => {
    (window as unknown as Record<string, unknown>).MegsyAndroid = {};
    render(<CookieConsentBanner />);
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
  });

  it("renders Arabic copy on Arabic pages", () => {
    document.documentElement.lang = "ar";
    render(<CookieConsentBanner />);
    expect(screen.getByRole("button", { name: "موافق" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "رفض" })).toBeInTheDocument();
  });
});
