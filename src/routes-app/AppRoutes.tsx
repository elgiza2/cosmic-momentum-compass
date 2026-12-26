import { useEffect, useState } from "react";
import { Route, Navigate, Link, useLocation } from "react-router-dom";
import { lazyWithRetry as lazy } from "@/lib/lazyWithRetry";
import { bootstrapAuth, getAuthState, subscribeAuthState } from "@/lib/authStore";
import { cachedOwner } from "@/lib/offlineCache";
import { ProtectedRoute } from "./routeHelpers";
import { AnimatedShell } from "./AnimatedShell";
import { OnboardingGate } from "./OnboardingGate";
import { AuthStepHistory } from "./AuthStepHistory";
import {
  AuthPage,
  OAuthCallbackPage,
  OAuthAuthorizePage,
  ResetPasswordPage,
  ChangeEmailPage,
  ChangePasswordPage,
  TwoFactorPage,
  MfaChallengePage,
  DeleteAccountPage,
  AcceptInvitePage,
  LegalDocPage,
  CompanyPage,
  DocsPage,
} from "./lazyPages";

// In-SPA /welcome is the same approved first-open gate as the TanStack
// /welcome route (src/routes/welcome.tsx) — one shared component, so a
// signed-in user goes home/to their plan, a returning guest (v3 seen)
// goes to /auth?mode=signup with plan/interval/ref preserved, and a
// first-visit guest sees the first-open slides. The old WelcomeGate /
// WelcomeTour are no longer routed here.
const FirstOpenGate = lazy(() => import("@/pages/welcome/FirstOpenGate").then((m) => ({ default: m.FirstOpenGate })));
const CeyoSettings = lazy(() => import("@/pages/ceyo/CeyoSettings"));
const GiftCardsPage = lazy(() => import("@/pages/ceyo/GiftCardsPage"));
const AppSumoRedeemPage = lazy(() => import("@/pages/ceyo/AppSumoRedeemPage"));
// Hamza Dec 25-26: his full-preview file itself is the app UI. Every old
// page routes to the preview shell; the only real-page fallbacks left are
// signup/auth (AuthPage, untouched) and payment (plans checkout + gift
// redeem via ?real=1). Account deletion keeps its real page for safety.
const PreviewShellPage = lazy(() => import("@/pages/preview-shell/PreviewShellPage"));
const OnboardingPage = lazy(() => import("@/pages/onboarding/OnboardingPage"));
const guard = (el: React.ReactNode, guest?: string) => <ProtectedRoute guestEntry={guest}>{el}</ProtectedRoute>;
const shell = (screen: string, _legacy?: React.ReactNode) =>
  guard(<OnboardingGate><PreviewShellPage initialScreen={screen} /></OnboardingGate>, "/welcome");

/**
 * The real payment page must render for ?real=1 (the preview shell's
 * pay/redeem actions) AND for a payment-provider return: Dodo and Kashier
 * redirect back to /settings/plans?order=<id> (gift cards likewise), and
 * the preview shell would show a mock plans screen that never reflects
 * the settled plan/gift. Note the real page itself does not read ?order=
 * — settlement is the provider webhook plus CheckoutSheet polling while
 * it is mounted; the return landing here only avoids the mock screen.
 */
export function shouldRenderRealPaymentPage(search: string): boolean {
  const params = new URLSearchParams(search);
  return params.has("real") || !!params.get("order")?.trim();
}

export function PaymentShell({ screen, children }: { screen: string; children: React.ReactNode }) {
  const { search } = useLocation();
  return guard(
    <OnboardingGate>{shouldRenderRealPaymentPage(search) ? children : <PreviewShellPage initialScreen={screen} />}</OnboardingGate>,
    "/welcome",
  );
}
const paymentShell = (screen: string, legacy: React.ReactNode) => <PaymentShell screen={screen}>{legacy}</PaymentShell>;

/** /settings/<section> -> preview-shell screen. Every section linked
 *  anywhere in the app is listed explicitly; anything unlisted is an
 *  unknown section and redirects to /settings instead of silently
 *  rendering the account screen under a wrong URL. */
export const SECTION_SCREEN: Record<string, string> = {
  plans: "plans", subscription: "subscription", billing: "subscription", usage: "usage", "manage-usage": "manageUsage",
  apps: "connect", connect: "connect", integrations: "connect", mcp: "connect",
  vault: "vault", devices: "devices", permissions: "permissions",
  computer: "computer", "bot-computer": "botComputer", passkeys: "passkeys", texting: "texting",
  phone: "texting", memory: "importMemory", referrals: "earn", earn: "earn", "gift-cards": "gift",
  "free-subscription": "freeSub", feedback: "feedback", timezone: "timezone", language: "language",
  appearance: "appearance", customization: "appearance", notifications: "notif",
  privacy: "dataSharing", "data-sharing": "dataSharing", "auto-topup": "autoTopup",
  routines: "routines", library: "library", skills: "skills", payout: "payout", "whats-new": "whatsNew",
  account: "accountSettings", profile: "accountSettings", general: "accountSettings", overview: "accountSettings",
  help: "helpCenter", support: "helpCenter", legal: "legal",
};
/** Sections with a real page but no preview-shell screen: render the real
 *  CeyoSettings section (it switches on the URL) instead of a wrong screen. */
export const REAL_SETTINGS_SECTIONS = new Set(["storage", "report-content", "android"]);
/** Sub-paths that legitimately render their section's screen. */
const SECTION_SUBS: Record<string, string[]> = { profile: ["edit"], account: ["edit"] };

/**
 * /settings/security is the back target of the real change-email /
 * change-password / two-factor / delete-account pages, but neither the
 * preview account screen nor the real Account page links back into them.
 * This hub is that missing index — every row is an existing real route.
 */
export function SecuritySettingsHub() {
  const rows: [string, string, string?][] = [
    ["Change email", "/settings/change-email"],
    ["Change password", "/settings/change-password"],
    ["Two-factor authentication", "/settings/two-factor"],
    ["Passkeys", "/settings/passkeys"],
    ["Manage devices", "/settings/devices"],
    ["Delete account", "/settings/delete-account", "danger"],
  ];
  return (
    <main className="mx-auto min-h-dvh w-full max-w-xl bg-background px-6 py-10 text-foreground">
      <Link to="/settings" className="text-sm text-muted-foreground">← Settings</Link>
      <h1 className="mt-4 text-2xl font-bold">Security</h1>
      <nav aria-label="Security settings" className="mt-6 divide-y divide-border rounded-2xl border border-border">
        {rows.map(([label, to, tone]) => (
          <Link key={to} to={to} className={`flex min-h-14 items-center justify-between px-5 py-3 ${tone === "danger" ? "text-destructive" : ""}`}>
            <span>{label}</span><span aria-hidden="true">›</span>
          </Link>
        ))}
      </nav>
    </main>
  );
}

export function SettingsShell() {
  const { pathname, search, hash } = useLocation();
  const [, , section = "", sub = ""] = pathname.split("/");
  if ((section === "plans" || section === "gift-cards") && shouldRenderRealPaymentPage(search))
    return guard(<OnboardingGate>{section === "plans" ? <CeyoSettings /> : <GiftCardsPage />}</OnboardingGate>, "/welcome");
  // A payment return that lands on the subscription/billing alias must
  // not strand the order id on the preview's mock subscription screen.
  if ((section === "subscription" || section === "billing") && new URLSearchParams(search).get("order")?.trim())
    return <Navigate to={`/settings/plans${search}${hash}`} replace />;
  if (section === "security" && !sub)
    return guard(<OnboardingGate><SecuritySettingsHub /></OnboardingGate>, "/welcome");
  if (REAL_SETTINGS_SECTIONS.has(section) && !sub)
    return guard(<OnboardingGate><CeyoSettings /></OnboardingGate>, "/welcome");
  const screen = SECTION_SCREEN[section];
  if (!screen) return <Navigate to={`/settings${search}${hash}`} replace />;
  if (sub && !SECTION_SUBS[section]?.includes(sub))
    return <Navigate to={`/settings/${section}${search}${hash}`} replace />;
  return shell(screen);
}

/**
 * /landing is an entry alias, not a signup order: a signed-in user goes
 * home (keeping plan/ref params), a guest goes to the first-open slides
 * (/welcome, then signup) with those params preserved, and while the
 * session is still resolving nobody is bounced on a guess. A cached
 * returning account goes home immediately, matching ProtectedRoute.
 */
export function LandingRedirect({ currentUserId }: { currentUserId?: string | null } = {}) {
  bootstrapAuth();
  const [state, setState] = useState(getAuthState);
  const location = useLocation();
  useEffect(() => {
    setState(getAuthState());
    const unsubscribe = subscribeAuthState(setState);
    return () => { unsubscribe(); };
  }, []);
  if (currentUserId || state.authenticated || (!state.resolved && cachedOwner()))
    return <Navigate to={`/${location.search}${location.hash}`} replace />;
  if (!state.resolved)
    return <div role="status" aria-label="Loading your session" className="grid min-h-dvh place-content-center bg-background text-foreground">One moment…</div>;
  // Guest: first-open slides first, then signup (seen guests skip
  // straight to signup inside FirstOpenGate), params preserved.
  return <Navigate to={`/welcome${location.search}${location.hash}`} replace />;
}

/** Unknown URL: a real 404 page for guests and signed-in users alike,
 *  never a silent home redirect that lands guests on signup. (HTTP
 *  status on app/web hosts is still the SPA shell's 200; the landing
 *  host already returns a true 404 from hostRouting.server.ts.) */
export function NotFoundPage() {
  const { pathname } = useLocation();
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-xl place-content-center bg-background px-6 text-center text-foreground">
      <p className="text-sm font-semibold tracking-widest text-muted-foreground">404</p>
      <h1 className="mt-3 text-3xl font-bold">Page not found</h1>
      <p className="mt-3 text-muted-foreground">That page does not exist{pathname ? <>: <span className="break-all">{pathname}</span></> : null}.</p>
      <nav className="mt-8 flex flex-wrap justify-center gap-3" aria-label="Ceyo">
        <Link to="/" className="inline-flex min-h-11 items-center rounded-full bg-foreground px-6 font-semibold text-background">Ceyo home</Link>
        <Link to="/pricing" className="inline-flex min-h-11 items-center rounded-full border border-border px-6 font-semibold">Pricing</Link>
        <Link to="/docs" className="inline-flex min-h-11 items-center rounded-full border border-border px-6 font-semibold">Docs</Link>
      </nav>
    </main>
  );
}

/** Redirect that keeps the query string (plan/ref intent) intact. */
export function SearchPreservingRedirect({ to }: { to: string }) {
  const location = useLocation();
  return <Navigate to={`${to}${location.search}${location.hash}`} replace />;
}

/**
 * `/chat` is the bot home (the chat itself is `/?chat=bot:<id>`), but the
 * query string must survive the redirect: the Android assistant / Dynamic
 * Island loads `/chat?voice=1` to auto-start a voice call, and dropping
 * `voice=1` here left the island on "Wait" with no call ever starting.
 */
export function ChatRedirect() {
  const location = useLocation();
  return <Navigate to={`/${location.search}${location.hash}`} replace />;
}

/** Ceyo: landing, sign-in, the bot home and settings. Everything else returns home. */
const isComputerHost = () =>
  typeof window !== "undefined" && window.location.hostname === "computer.ceyo.si";

export const AppRoutes = (props: { currentUserId: string | null }) => (
  <>
    {/* computer.ceyo.si is the dedicated Agent Computer / pairing surface;
        /computer serves the same page on every host. */}
    <Route path="/" element={shell(isComputerHost() ? "computer" : "home")} />
    <Route path="/computer" element={shell("computer")} />
    <Route path="/index" element={shell("home")} />
    <Route path="/g/:username" element={shell("home")} />
    <Route path="/welcome" element={<FirstOpenGate />} />
    <Route path="/landing" element={<LandingRedirect currentUserId={props.currentUserId} />} />
    {/* Post-signup slides: new accounts only (OnboardingGate sends them here; old/completed go home). */}
    <Route path="/onboarding" element={guard(<OnboardingGate><OnboardingPage /></OnboardingGate>, "/welcome")} />

    <Route element={<AnimatedShell />}>
      <Route path="/auth" element={<AuthStepHistory><AuthPage /></AuthStepHistory>} />
      <Route path="/login" element={<AuthStepHistory><AuthPage /></AuthStepHistory>} />
      <Route path="/signin" element={<AuthStepHistory><AuthPage /></AuthStepHistory>} />
      <Route path="/signup" element={<AuthStepHistory><AuthPage /></AuthStepHistory>} />
      <Route path="/register" element={<AuthStepHistory><AuthPage /></AuthStepHistory>} />
      <Route path="/auth/callback/:provider" element={<OAuthCallbackPage />} />
      <Route path="/auth/mfa" element={<MfaChallengePage />} />
      <Route path="/oauth/authorize" element={<OAuthAuthorizePage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/invite/:token" element={<AcceptInvitePage />} />
      <Route path="/settings/change-email" element={guard(<ChangeEmailPage />)} />
      <Route path="/settings/change-password" element={guard(<ChangePasswordPage />)} />
      <Route path="/settings/two-factor" element={guard(<TwoFactorPage />)} />
      <Route path="/settings/delete-account" element={guard(<DeleteAccountPage />)} />
    </Route>

    <Route path="/settings/plans" element={paymentShell("plans", <CeyoSettings />)} />
    <Route path="/settings/apps" element={shell("connect")} />
    <Route path="/settings/apps/category/:slug" element={shell("appDetail")} />
    <Route path="/settings/apps/:appId" element={shell("appDetail")} />
    <Route path="/settings/apps/:appId/permissions" element={shell("appDetail")} />
    <Route path="/agents" element={<SearchPreservingRedirect to="/" />} />
    <Route path="/wallet" element={<SearchPreservingRedirect to="/settings/plans" />} />
    {/* In-SPA /pricing (e.g. CompanyPage's Pricing link, intercepted by
        InternalLinkInterceptor) used to fall into the catch-all and land
        home, dropping plan/ref intent. A full page load still hits the
        TanStack /pricing landing route before the SPA mounts. */}
    <Route path="/pricing" element={<SearchPreservingRedirect to="/settings/plans" />} />
    <Route path="/usage" element={<SearchPreservingRedirect to="/settings/usage" />} />
    <Route path="/integrations" element={<SearchPreservingRedirect to="/settings/apps" />} />
    <Route path="/referrals" element={<SearchPreservingRedirect to="/settings/referrals" />} />
    <Route path="/referral" element={<SearchPreservingRedirect to="/settings/referrals" />} />
    <Route path="/settings" element={shell("accountSettings")} />
    <Route path="/settings/gift-cards" element={paymentShell("gift", <GiftCardsPage />)} />
    {/* Public: AppSumo buyers redeem before they have an account. */}
    <Route path="/appsumo" element={<AppSumoRedeemPage />} />
    <Route path="/redeem" element={<AppSumoRedeemPage />} />
    <Route path="/settings/:section" element={<SettingsShell />} />
    <Route path="/settings/:section/:sub" element={<SettingsShell />} />

    <Route path="/terms" element={<LegalDocPage slug="terms" />} />
    <Route path="/privacy" element={<LegalDocPage slug="privacy" />} />
    <Route path="/subscription-terms" element={<LegalDocPage slug="subscription-terms" />} />
    <Route path="/refund" element={<LegalDocPage slug="refund" />} />
    <Route path="/about" element={<CompanyPage slug="about" />} />
    <Route path="/contact" element={<CompanyPage slug="contact" />} />
    {/* Guessed support URLs land on real help, not the home redirect. */}
    <Route path="/support" element={<SearchPreservingRedirect to="/contact" />} />
    <Route path="/help" element={<SearchPreservingRedirect to="/docs" />} />
    <Route path="/research" element={<CompanyPage slug="research" />} />
    <Route path="/advisors" element={<CompanyPage slug="advisors" />} />
    <Route path="/news" element={<CompanyPage slug="news" />} />
    <Route path="/cookies" element={<LegalDocPage slug="cookies" />} />
    <Route path="/security" element={<LegalDocPage slug="security" />} />
    <Route path="/docs" element={<DocsPage />} />
    <Route path="/docs/:slug" element={<DocsPage />} />

    <Route path="/link/whatsapp" element={shell("connect")} />
    <Route path="/chat" element={<ChatRedirect />} />
    <Route path="/library" element={shell("library")} />
    <Route path="/library/preview/:id" element={shell("library")} />
    <Route path="*" element={<NotFoundPage />} />
  </>
);
