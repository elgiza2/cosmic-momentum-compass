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
  AgentHubPage,
  LibraryPage,
  FilePreviewPage,
  WhatsAppLinkPage,
  InvitePage,
} from "./lazyPages";

const OnboardingPage = lazy(() => import("@/pages/onboarding/OnboardingPage"));
const WelcomeGate = lazy(() => import("@/pages/agent/hub/WelcomeGate").then((m) => ({ default: m.WelcomeGate })));
const CeyoAppsSettings = lazy(() => import("@/pages/ceyo/CeyoAppsSettings"));
const CeyoSettings = lazy(() => import("@/pages/ceyo/CeyoSettings"));
const GiftCardsPage = lazy(() => import("@/pages/ceyo/GiftCardsPage"));
const CheckoutPage = lazy(() => import("@/pages/ceyo/CheckoutPage"));
const AppSumoRedeemPage = lazy(() => import("@/pages/ceyo/AppSumoRedeemPage"));
const ComputerPage = lazy(() => import("@/pages/ceyo/ComputerPage"));

const guard = (el: React.ReactNode, guest?: string) => <ProtectedRoute guestEntry={guest}>{el}</ProtectedRoute>;
const home = <Navigate to="/" replace />; export function NotFoundPage(){ if(typeof document!=="undefined") document.title="404 — Page not found — Ceyo"; return (<main style={{minHeight:"100vh",display:"grid",placeItems:"center",background:"#0b0b0f",color:"#fff",fontFamily:"system-ui,sans-serif",textAlign:"center",padding:24}}><div><p style={{fontSize:72,fontWeight:800,margin:0}}>404</p><h1>Page not found</h1><p style={{opacity:.75}}>This link does not exist on Ceyo.</p><p><a href="/" style={{color:"#fff",textDecoration:"underline"}}>Go to Ceyo home</a></p></div></main>); }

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
    <Route path="/" element={isComputerHost() ? <ComputerPage /> : guard(<OnboardingGate><AgentHubPage /></OnboardingGate>, "/auth?mode=signup")} />
    <Route path="/computer" element={<ComputerPage />} /><Route path="/bots" element={home} />
    <Route path="/index" element={guard(<OnboardingGate><AgentHubPage /></OnboardingGate>, "/auth?mode=signup")} />
    <Route path="/g/:username" element={guard(<OnboardingGate><AgentHubPage /></OnboardingGate>, "/auth?mode=signup")} />
    <Route path="/welcome" element={<WelcomeGate />} />
    <Route path="/landing" element={<Navigate to="/auth?mode=signup" replace />} />
    <Route path="/onboarding" element={guard(<OnboardingPage />)} />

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

    <Route path="/integrations" element={<Navigate to="/settings/apps" replace />} />
    <Route path="/settings/apps" element={guard(<CeyoAppsSettings />)} />
    <Route path="/settings/apps/category/:slug" element={guard(<CeyoAppsSettings />)} />
    <Route path="/settings/apps/:appId" element={guard(<CeyoAppsSettings />)} />
    <Route path="/settings/apps/:appId/permissions" element={guard(<CeyoAppsSettings />)} />
    <Route path="/agents" element={<Navigate to="/" replace />} />
    <Route path="/wallet" element={<Navigate to="/settings/plans" replace />} />
    {/* Separate full checkout page (owner Dec 30): /checkout must exist in
        this SPA router too — it only lived in the TanStack tree, so
        Subscribe taps on web.ceyo.si matched "*" and bounced home. */}
    <Route path="/checkout" element={guard(<CheckoutPage />)} />
    <Route path="/billing/checkout" element={<Navigate to="/checkout" replace />} />
    <Route path="/referrals" element={<Navigate to="/settings/referrals" replace />} />
    <Route path="/referral" element={<Navigate to="/settings/referrals" replace />} />
    <Route path="/referral/:code" element={<InvitePage />} />
    <Route path="/settings" element={guard(<CeyoSettings />)} />
    <Route path="/settings/gift-cards" element={guard(<GiftCardsPage />)} />
    {/* Public: AppSumo buyers redeem before they have an account. */}
    <Route path="/appsumo" element={<AppSumoRedeemPage />} />
    <Route path="/redeem" element={<AppSumoRedeemPage />} />
    <Route path="/settings/:section" element={guard(<CeyoSettings />)} />
    <Route path="/settings/:section/:sub" element={guard(<CeyoSettings />)} />

    <Route path="/terms" element={<LegalDocPage slug="terms" />} />
    <Route path="/privacy" element={<LegalDocPage slug="privacy" />} />
    <Route path="/subscription-terms" element={<LegalDocPage slug="subscription-terms" />} /><Route path="/subscription" element={<Navigate to="/subscription-terms" replace />} />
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

    <Route path="/link/whatsapp" element={guard(<WhatsAppLinkPage />)} />
    <Route path="/chat" element={<ChatRedirect />} />
    <Route path="/library" element={guard(<LibraryPage />)} />
    <Route path="/library/preview/:id" element={guard(<FilePreviewPage />)} />
    <Route path="*" element={<NotFoundPage />} />
  </>
);
