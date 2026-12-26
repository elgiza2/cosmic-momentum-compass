import { describe, expect, it } from "vitest";
import { hasSeenWelcome, markWelcomeSeen, signupPathFromSearch, welcomeRedirect } from "./welcomeGate";

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("welcome gate", () => {
  it("first-visit guest sees Welcome before signup", () => {
    expect(welcomeRedirect({ signedIn: false, seen: false, search: "" })).toBeNull();
    expect(welcomeRedirect({ signedIn: false, seen: false, search: "?plan=pro&interval=monthly" })).toBeNull();
  });

  it("returning guest who finished Welcome goes straight to signup, keeping plan/ref", () => {
    expect(welcomeRedirect({ signedIn: false, seen: true, search: "" })).toBe("/auth?mode=signup");
    expect(welcomeRedirect({ signedIn: false, seen: true, search: "?plan=ultra&interval=yearly&ref=abc_1" }))
      .toBe("/auth?mode=signup&plan=ultra&interval=yearly&ref=abc_1&redirect=%2Fsettings%2Fplans%3Fplan%3Dultra%26interval%3Dyearly");
  });

  it("signed-in users are unaffected", () => {
    expect(welcomeRedirect({ signedIn: true, seen: false, search: "?plan=pro" })).toBe("/settings/plans?plan=pro");
    expect(welcomeRedirect({ signedIn: true, seen: true, search: "" })).toBe("/");
  });

  it("keeps a safe internal deep-link redirect through Welcome, drops auth loops", () => {
    expect(signupPathFromSearch("?redirect=%2Fsettings%2Fplans%3Forder%3Dceyo_abc&utm_source=facebook&fbclid=fb1"))
      .toBe("/auth?mode=signup&utm_source=facebook&fbclid=fb1&redirect=%2Fsettings%2Fplans%3Forder%3Dceyo_abc");
    expect(signupPathFromSearch("?redirect=%2Fauth%3Fmode%3Dsignup")).toBe("/auth?mode=signup");
    expect(signupPathFromSearch("?redirect=%2F%2Fevil.example")).toBe("/auth?mode=signup");
  });

  it("drops non-allowlisted signup params", () => {
    expect(signupPathFromSearch("?plan=evil&interval=weekly&ref=<script>&redirect=https://evil.example"))
      .toBe("/auth?mode=signup");
  });

  it("seen flag round-trips through both keys", () => {
    const s = mem();
    expect(hasSeenWelcome(s)).toBe(false);
    markWelcomeSeen(s);
    expect(hasSeenWelcome(s)).toBe(true);
    const legacy = mem();
    legacy.setItem("megsy_seen_welcome_v2", "1");
    expect(hasSeenWelcome(legacy)).toBe(true);
  });
});
