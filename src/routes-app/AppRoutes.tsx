import { Route, Navigate, useLocation } from "react-router-dom";
import { lazyWithRetry as lazy } from "@/lib/lazyWithRetry";
import { ProtectedRoute } from "./routeHelpers";
import { AnimatedShell } from "./AnimatedShell";
import { OnboardingGate } from "./OnboardingGate";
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
const realPage = () => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("real");
const shell = (screen: string, _legacy?: React.ReactNode) =>
  guard(<OnboardingGate><PreviewShellPage initialScreen={screen} /></OnboardingGate>, "/auth?mode=signup");
const paymentShell = (screen: string, legacy: React.ReactNode) =>
  guard(<OnboardingGate>{realPage() ? legacy : <PreviewShellPage initialScreen={screen} />}</OnboardingGate>, "/auth?mode=signup");
const SECTION_SCREEN: Record<string, string> = {
  plans: "plans", subscription: "subscription", usage: "usage", "manage-usage": "manageUsage",
  apps: "connect", connect: "connect", vault: "vault", devices: "devices", permissions: "permissions",
  computer: "computer", "bot-computer": "botComputer", passkeys: "passkeys", texting: "texting",
  phone: "texting", memory: "importMemory", referrals: "earn", earn: "earn", "gift-cards": "gift",
  feedback: "feedback", timezone: "timezone", language: "language", appearance: "appearance",
  "data-sharing": "dataSharing", "auto-topup": "autoTopup", routines: "routines", library: "library",
  account: "accountSettings", profile: "accountSettings", help: "helpCenter", legal: "legal",
};
function SettingsShell() {
  const { pathname } = useLocation();
  const section = pathname.split("/")[2] || "";
  if ((section === "plans" || section === "gift-cards") && realPage())
    return guard(<OnboardingGate>{section === "plans" ? <CeyoSettings /> : <GiftCardsPage />}</OnboardingGate>, "/auth?mode=signup");
  return shell(SECTION_SCREEN[section] || "accountSettings");
}

const guard = (el: React.ReactNode, guest?: string) => <ProtectedRoute guestEntry={guest}>{el}</ProtectedRoute>;
const home = <Navigate to="/" replace />;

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

export const AppRoutes = (_props: { currentUserId: string | null }) => (
  <>
    {/* computer.ceyo.si is the dedicated Agent Computer / pairing surface;
        /computer serves the same page on every host. */}
    <Route path="/" element={shell(isComputerHost() ? "computer" : "home")} />
    <Route path="/computer" element={shell("computer")} />
    <Route path="/index" element={shell("home")} />
    <Route path="/g/:username" element={shell("home")} />
    <Route path="/welcome" element={<FirstOpenGate />} />
    <Route path="/landing" element={<Navigate to="/auth?mode=signup" replace />} />
    <Route path="/onboarding" element={shell("home")} />

    <Route element={<AnimatedShell />}>
      <Route path="/auth" element={<AuthPage />} />
      <Route path="/login" element={<AuthPage />} />
      <Route path="/signin" element={<AuthPage />} />
      <Route path="/signup" element={<AuthPage />} />
      <Route path="/register" element={<AuthPage />} />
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
    <Route path="/agents" element={<Navigate to="/" replace />} />
    <Route path="/wallet" element={<Navigate to="/settings/plans" replace />} />
    <Route path="/referrals" element={<Navigate to="/settings/referrals" replace />} />
    <Route path="/referral" element={<Navigate to="/settings/referrals" replace />} />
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
    <Route path="/support" element={<Navigate to="/contact" replace />} />
    <Route path="/help" element={<Navigate to="/docs" replace />} />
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
    <Route path="*" element={home} />
  </>
);
