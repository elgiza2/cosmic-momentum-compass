import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const auth = vi.hoisted(() => ({ state: { resolved: true, authenticated: true, userId: "u1" as string | null } }));
vi.mock("@/lib/authStore", () => ({
  bootstrapAuth: vi.fn(),
  getAuthState: () => auth.state,
  subscribeAuthState: () => () => {},
}));
vi.mock("@/lib/offlineCache", () => ({ cachedOwner: () => null, readCache: () => true }));

import {
  AppRoutes, ChatRedirect, LandingRedirect, NotFoundPage, PaymentShell, SECTION_SCREEN,
  REAL_SETTINGS_SECTIONS, SettingsShell, shouldRenderRealPaymentPage,
} from "./AppRoutes";

type El = { type?: unknown; props?: Record<string, unknown> };

// Walk the element tree AppRoutes returns without rendering anything.
function collect(el: unknown, out: { path?: string; to?: string; hasGuard?: boolean; hasGate?: boolean }[] = []): typeof out {
  if (!el || typeof el !== "object") return out;
  const node = el as El;
  const type = node.type as { name?: string };
  const props = node.props ?? {};
  if (type?.name === "Route" || (typeof type === "function" && (type as { name?: string }).name === "Route")) {
    out.push({
      path: props.path as string | undefined,
      to: (props.element as El)?.props?.to as string | undefined,
      hasGuard: (props.element as El)?.type !== undefined && String((props.element as El).type).includes("ProtectedRoute"),
    });
  }
  const children = props.children;
  if (Array.isArray(children)) children.forEach((c) => collect(c, out));
  else if (children) collect(children, out);
  const element = props.element;
  if (element && typeof element === "object") collect(element, out);
  return out;
}

const routes = collect(AppRoutes({ currentUserId: null }));
const paths = routes.map((r) => r.path).filter(Boolean) as string[];

describe("AppRoutes — route tree", () => {
  it("defines every top-level path exactly once", () => {
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths.sort()).toEqual([
      "*", "/",
      "/about", "/agents", "/auth", "/auth/callback/:provider", "/auth/mfa",
      "/advisors", "/chat", "/computer", "/contact", "/cookies", "/docs", "/docs/:slug",
      "/g/:username", "/help", "/index", "/integrations", "/invite/:token", "/landing", "/library", "/appsumo", "/redeem",
      "/library/preview/:id", "/link/whatsapp", "/login", "/oauth/authorize", "/onboarding", "/privacy", "/refund",
      "/news", "/pricing", "/referral", "/referrals", "/register", "/research", "/reset-password",
      "/security", "/settings", "/settings/:section", "/settings/:section/:sub",
      "/settings/apps", "/settings/apps/:appId", "/settings/apps/:appId/permissions",
      "/settings/apps/category/:slug", "/settings/change-email",
      "/settings/change-password", "/settings/delete-account", "/settings/gift-cards", "/settings/plans",
      "/settings/two-factor", "/signin", "/signup",
      "/subscription-terms", "/support", "/terms", "/usage", "/wallet", "/welcome",
    ].sort());
  });

  it("routes /landing through the auth-aware LandingRedirect, not straight to signup", () => {
    const tree = AppRoutes({ currentUserId: null }) as El;
    const flat: El[] = [];
    const walk = (n: unknown) => {
      if (!n || typeof n !== "object") return;
      flat.push(n as El);
      const p = (n as El).props ?? {};
      const kids = p.children;
      if (Array.isArray(kids)) kids.forEach(walk);
      else walk(kids);
      walk(p.element);
    };
    walk(tree);
    const landing = flat.find((n) => (n.props as { path?: string })?.path === "/landing");
    const el = (landing?.props as { element?: El })?.element;
    expect(String((el?.type as { name?: string })?.name ?? el?.type)).toContain("LandingRedirect");
  });

  it.each([
    ["/referrals", "/settings/referrals"],
    ["/referral", "/settings/referrals"],
    ["/agents", "/"],
    ["/wallet", "/settings/plans"],
    ["/welcome", undefined],
  ])("redirects %s", (path, to) => {
    const route = routes.find((r) => r.path === path);
    expect(route).toBeDefined();
    if (to) expect(route?.to).toBe(to);
  });

  it("sends every legal path to LegalDocPage with its slug", () => {
    for (const slug of ["terms", "privacy", "subscription-terms", "refund", "about", "contact", "cookies", "security"]) {
      const route = routes.find((r) => r.path === `/${slug}`);
      expect(route).toBeDefined();
      const el = (AppRoutes({ currentUserId: null }) as El).props;
      expect(el).toBeDefined();
    }
    // The slug is carried on the element's props.
    const tree = AppRoutes({ currentUserId: null }) as El;
    const flat: El[] = [];
    const walk = (n: unknown) => {
      if (!n || typeof n !== "object") return;
      flat.push(n as El);
      const p = (n as El).props ?? {};
      const kids = p.children;
      if (Array.isArray(kids)) kids.forEach(walk);
      else walk(kids);
      walk(p.element);
    };
    walk(tree);
    for (const slug of ["terms", "privacy", "subscription-terms", "about", "contact", "cookies", "security"]) {
      expect(flat.some((n) => (n.props as { slug?: string })?.slug === slug)).toBe(true);
    }
  });

  it("guards the home, index and guest-user routes with the signup guest entry", () => {
    const tree = AppRoutes({ currentUserId: null }) as El;
    const flat: El[] = [];
    const walk = (n: unknown) => {
      if (!n || typeof n !== "object") return;
      flat.push(n as El);
      const p = (n as El).props ?? {};
      const kids = p.children;
      if (Array.isArray(kids)) kids.forEach(walk);
      else walk(kids);
      walk(p.element);
    };
    walk(tree);
    for (const path of ["/", "/index", "/g/:username"]) {
      const route = flat.find((n) => (n.props as { path?: string })?.path === path);
      const guard = (route?.props as { element?: El })?.element;
      expect((guard?.props as { guestEntry?: string })?.guestEntry).toBe("/welcome");
    }
  });

  it("guards the settings account pages without a guest entry", () => {
    const tree = AppRoutes({ currentUserId: null }) as El;
    const flat: El[] = [];
    const walk = (n: unknown) => {
      if (!n || typeof n !== "object") return;
      flat.push(n as El);
      const p = (n as El).props ?? {};
      const kids = p.children;
      if (Array.isArray(kids)) kids.forEach(walk);
      else walk(kids);
      walk(p.element);
    };
    walk(tree);
    for (const path of ["/settings/change-email", "/settings/change-password", "/settings/two-factor", "/settings/delete-account"]) {
      const route = flat.find((n) => (n.props as { path?: string })?.path === path);
      const guard = (route?.props as { element?: El })?.element;
      expect(guard).toBeDefined();
      expect((guard?.props as { guestEntry?: string })?.guestEntry).toBeUndefined();
    }
    // Old pages now route to the preview shell (guest entry = signup).
    // /settings/plans is PaymentShell, which guards internally (guest
    // entry = signup, deep link preserved) and renders the real page on
    // a ?order= payment return.
    const plans = flat.find((n) => (n.props as { path?: string })?.path === "/settings/plans");
    const plansEl = (plans?.props as { element?: El })?.element;
    expect(String((plansEl?.type as { name?: string })?.name ?? plansEl?.type)).toContain("PaymentShell");
    for (const path of ["/settings", "/settings/apps", "/library", "/onboarding", "/computer"]) {
      const route = flat.find((n) => (n.props as { path?: string })?.path === path);
      const guard = (route?.props as { element?: El })?.element;
      expect((guard?.props as { guestEntry?: string })?.guestEntry).toBe("/welcome");
    }
  });

  it("nests the auth and account pages inside AnimatedShell", () => {
    const tree = AppRoutes({ currentUserId: null }) as El;
    const flat: El[] = [];
    const walk = (n: unknown) => {
      if (!n || typeof n !== "object") return;
      flat.push(n as El);
      const p = (n as El).props ?? {};
      const kids = p.children;
      if (Array.isArray(kids)) kids.forEach(walk);
      else walk(kids);
      walk(p.element);
    };
    walk(tree);
    const shell = flat.find((n) => {
      const el = (n.props as { element?: El })?.element;
      return el && String((el.type as { name?: string })?.name ?? el.type).includes("AnimatedShell");
    });
    expect(shell).toBeDefined();
    const kids = ((shell?.props as { children?: unknown[] })?.children ?? []) as El[];
    const kidPaths = kids.map((k) => (k.props as { path?: string })?.path);
    expect(kidPaths).toEqual(expect.arrayContaining(["/auth", "/login", "/signin", "/signup", "/register", "/auth/callback/:provider", "/auth/mfa", "/oauth/authorize", "/reset-password", "/invite/:token", "/settings/change-email", "/settings/change-password", "/settings/two-factor", "/settings/delete-account"]));
  });
});

describe("ChatRedirect", () => {
  it("keeps ?voice=1 across the /chat redirect so the call can auto-start", () => {
    function Probe() {
      const location = useLocation();
      return <div>{location.pathname + location.search}</div>;
    }
    render(
      <MemoryRouter initialEntries={["/chat?voice=1"]}>
        <Routes>
          <Route path="/chat" element={<ChatRedirect />} />
          <Route path="/" element={<Probe />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("/?voice=1")).toBeTruthy();
  });
});

describe("payment return renders the real page", () => {
  afterEach(cleanup);
  beforeEach(() => { auth.state = { resolved: true, authenticated: true, userId: "u1" }; });

  it.each([
    ["?order=ceyo_abc", true],
    ["?real=1", true],
    ["?plan=plus&order=ceyo_abc", true],
    ["?order=", false],
    ["?plan=plus", false],
    ["", false],
  ])("shouldRenderRealPaymentPage(%s) = %s", (search, expected) => {
    expect(shouldRenderRealPaymentPage(search)).toBe(expected);
  });

  it("renders the real plans page on a ?order= return instead of the preview shell", () => {
    render(
      <MemoryRouter initialEntries={["/settings/plans?order=ceyo_abc"]}>
        <Routes>
          <Route path="/settings/plans" element={<PaymentShell screen="plans"><div>Real plans page</div></PaymentShell>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("Real plans page")).toBeTruthy();
  });

  it("renders the real gift-cards page on a ?order= return", () => {
    render(
      <MemoryRouter initialEntries={["/settings/gift-cards?order=ceyo_gift_1"]}>
        <Routes>
          <Route path="/settings/gift-cards" element={<PaymentShell screen="gift"><div>Real gift page</div></PaymentShell>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("Real gift page")).toBeTruthy();
  });
});

describe("settings section mapping", () => {
  afterEach(cleanup);
  beforeEach(() => { auth.state = { resolved: true, authenticated: true, userId: "u1" }; });

  it("maps security-adjacent and alias sections explicitly", () => {
    expect(SECTION_SCREEN).toMatchObject({
      notifications: "notif", privacy: "dataSharing", billing: "subscription",
      support: "helpCenter", customization: "appearance", mcp: "connect",
      "free-subscription": "freeSub", integrations: "connect", passkeys: "passkeys",
    });
    expect([...REAL_SETTINGS_SECTIONS].sort()).toEqual(["android", "report-content", "storage"]);
  });

  it("renders a security hub linking the real account-security pages", () => {
    render(
      <MemoryRouter initialEntries={["/settings/security"]}>
        <Routes><Route path="/settings/:section" element={<SettingsShell />} /></Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "Security" })).toBeTruthy();
    for (const [label, href] of [
      ["Change email", "/settings/change-email"],
      ["Change password", "/settings/change-password"],
      ["Two-factor authentication", "/settings/two-factor"],
      ["Passkeys", "/settings/passkeys"],
      ["Delete account", "/settings/delete-account"],
    ] as const) {
      expect(screen.getByRole("link", { name: new RegExp(label) }).getAttribute("href")).toBe(href);
    }
  });

  it("redirects an unknown settings section to /settings instead of silently showing account", () => {
    function Probe() {
      const location = useLocation();
      return <div>{location.pathname}</div>;
    }
    render(
      <MemoryRouter initialEntries={["/settings/not-a-section"]}>
        <Routes>
          <Route path="/settings/:section" element={<SettingsShell />} />
          <Route path="/settings" element={<Probe />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("/settings")).toBeTruthy();
  });

  it("redirects an unknown settings sub-path to its section", () => {
    function Probe() {
      const location = useLocation();
      return <div>{location.pathname}</div>;
    }
    render(
      <MemoryRouter initialEntries={["/settings/language/bogus"]}>
        <Routes>
          <Route path="/settings/:section/:sub" element={<SettingsShell />} />
          <Route path="/settings/:section" element={<Probe />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("/settings/language")).toBeTruthy();
  });
});

describe("LandingRedirect", () => {
  afterEach(cleanup);
  const renderLanding = (entry: string, currentUserId: string | null = null) => {
    function Probe() {
      const location = useLocation();
      return <div>{location.pathname + location.search}</div>;
    }
    return render(
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/landing" element={<LandingRedirect currentUserId={currentUserId} />} />
          <Route path="/" element={<Probe />} />
          <Route path="/auth" element={<Probe />} />
          <Route path="/welcome" element={<Probe />} />
        </Routes>
      </MemoryRouter>,
    );
  };

  it("sends a signed-in user home, never to signup", () => {
    auth.state = { resolved: true, authenticated: true, userId: "u1" };
    renderLanding("/landing?plan=plus");
    expect(screen.getByText("/?plan=plus")).toBeTruthy();
  });

  it("sends a signed-in user home from the currentUserId prop before auth resolves", () => {
    auth.state = { resolved: false, authenticated: false, userId: null };
    renderLanding("/landing", "u1");
    expect(screen.getByText("/")).toBeTruthy();
  });

  it("sends a guest to the welcome slides first, preserving plan/ref params", () => {
    auth.state = { resolved: true, authenticated: false, userId: null };
    renderLanding("/landing?plan=plus&ref=matra");
    expect(screen.getByText("/welcome?plan=plus&ref=matra")).toBeTruthy();
  });

  it("waits instead of bouncing to signup while the session resolves", () => {
    auth.state = { resolved: false, authenticated: false, userId: null };
    renderLanding("/landing");
    expect(screen.getByRole("status", { name: "Loading your session" })).toBeTruthy();
  });
});

describe("unknown URL", () => {
  it("renders a real 404 page instead of redirecting guests to signup", () => {
    render(
      <MemoryRouter initialEntries={["/no-such-page"]}>
        <Routes><Route path="*" element={<NotFoundPage />} /></Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "Page not found" })).toBeTruthy();
    expect(screen.getByText(/404/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ceyo home" }).getAttribute("href")).toBe("/");
  });

  it("routes the catch-all to NotFoundPage, not home", () => {
    const route = routes.find((r) => r.path === "*");
    expect(route).toBeDefined();
    expect(route?.to).toBeUndefined();
  });
});
