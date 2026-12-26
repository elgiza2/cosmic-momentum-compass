/**
 * Client boot side effects — adapted from the original Vite SPA `main.tsx`.
 * Dynamically imported from the "/$" route on the client only, before the
 * app tree mounts. Never imported during SSR.
 */

import { landingRedirect } from "@/config/domains";
// ceyo.si serves only the landing/public pages; the app lives on web.ceyo.si.
{
  const to = landingRedirect(window.location.host, window.location.pathname, window.location.search);
  if (to) window.location.replace(to);
}
// Register route prefetch loaders (hover/focus/touch intent prefetching).
import "@/lib/routePrefetch.registry";
// First visit ever → show the first-open onboarding instead of the chat.
// Key bumped to v3 with the approved 2026-12-25 first-open design so
// signed-out visitors who saw the old tour see the new screen once. The
// route (src/routes/welcome.tsx) marks v3 seen when the visitor continues
// to signup, so abandoning the screen re-shows it next visit, like the
// old tour. Runs before the router mounts so no chat frame paints first.
const __hasSession = () => {
  try {
    // OAuth/magic-link return: tokens land in the hash (or ?code=) before
    // Supabase exchanges them and before any cached hint exists. Rewriting
    // to /welcome here dropped the hash on the seen-guest signup redirect.
    if (/access_token=|refresh_token=/.test(window.location.hash)) return true;
    if (new URLSearchParams(window.location.search).has("code")) return true;
    if (localStorage.getItem("megsy_last_user_id")) return true;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && /^sb-.*-auth-token(\.\d+)?$/.test(k) && localStorage.getItem(k)) {
        return true;
      }
    }
  } catch {}
  return false;
};

const __firstVisitWelcome = (() => {
  try {
    if (window.location.hostname === "telegram.ceyo.si" || window.location.hostname === "computer.ceyo.si") return false;
    if (typeof window === "undefined") return false;
    const p = window.location.pathname.replace(/\/+$/, "") || "/";
    if (p !== "/" && p !== "/index" && p !== "/chat") return false;
    if (localStorage.getItem("megsy_seen_welcome_v3")) return false;
    // Signed-in users never see the first-run showcase, even on a new browser.
    if (__hasSession()) {
      localStorage.setItem("megsy_seen_welcome_v3", "1");
      return false;
    }
    window.history.replaceState(window.history.state, "", "/welcome" + window.location.search + window.location.hash);
    return true;
  } catch {
    return false;
  }
})();

import { installTapReliability } from "@/lib/tapReliability";
import { installAppInteractionPolicy } from "@/lib/appInteractionPolicy";
// Render-critical CSS loads from src/styles/app.css (imported by
// src/routes/__root.tsx, ships with the HTML). App-only sheets live in
// app-lazy.css and load with this boot chunk — awaited before the app
// mounts, so no unstyled paint in the app, and public landing/pricing/
// guide pages never download signed-in app CSS at all.
import "@/styles/app-lazy.css";
import { applyPerfTier } from "@/lib/deviceCapability";

// Classify the device before React mounts so the first painted frame already
// uses the cheap variant on low-end hardware (no visible downgrade flash).
applyPerfTier();

// Freeze CSS animations while the tab/app is hidden (smooth.css pauses on
// html[data-hidden]); they otherwise keep the GPU busy in the background.
try {
  const syncHidden = () => { document.documentElement.dataset.hidden = String(document.hidden); };
  document.addEventListener("visibilitychange", syncHidden);
  syncHidden();
} catch {}

// All fonts are loaded via Google Fonts <link> in index.html (Space Grotesk,
// DM Sans, Work Sans, Inter, Instrument Serif, Noto Serif Arabic, Cairo,
// Tajawal, Readex Pro). @fontsource imports were duplicating those payloads
// and blocking the JavaScript entry on slow mobile startup.

import { reportError, friendlyUserMessage, sanitizeErrorMessage } from "@/lib/errors";
import { toast as sonnerToast } from "sonner";
import { patchSupabaseAuth } from "@/integrations/supabase/patchAuth";
import { installGlobalLinkPrefetch } from "@/lib/globalLinkPrefetch";
import { registerAppServiceWorker } from "@/lib/registerSW";
import { recoverFromChunkLoadError } from "@/lib/chunkRecovery";
import { initUserLang, getUserLang, t as authT } from "@/lib/authI18n";
import { globalErrorMessage, shouldShowGlobalError } from "@/lib/globalErrorFeedback";
import { tryAutoLoginTelegram, isInsideTelegram, initTelegramWebApp } from "@/lib/telegramAuth";

// Notify the Telegram SDK we're ready as early as possible so `initData`
// is populated before the first sign-in attempt.
initTelegramWebApp();
import { initSentry, captureAppError } from "@/lib/sentry";

// Real-User Monitoring — Core Web Vitals (LCP/INP/CLS/TTFB/FCP) reported
// after first paint via requestIdleCallback so it never competes with LCP.
import { runOnIdle } from "@/lib/lazyOnIdle";
// Sentry + web-vitals are observability, never render-critical: both wait for
// idle so they can't delay the first paint on slow mobile devices. Errors that
// happen before Sentry boots are still caught by the window handlers below.
runOnIdle(() => {
  void initSentry();
  void import("@/lib/observability/client").then((m) => m.initObservability()).catch(() => undefined);
  void import("@/lib/webVitals").then((m) => m.initWebVitals());
});

// Kick off language init early so <html lang/dir> and stored preference are
// applied before the first React paint. Runs async; result already lives in
// localStorage so useUserLang() will see it on the first render.
void initUserLang();

// If the app is opened inside Telegram (Mini App), auto-sign-in the user
// via /harmony/auth. Runs in the background — landing renders immediately
// and the session appears once the request completes.
if (typeof window !== "undefined" && (window.location.hostname === "telegram.ceyo.si" || isInsideTelegram())) {
  void tryAutoLoginTelegram().then((ok) => {
    if (ok && /^\/(welcome|auth|pricing)(\/|$)/.test(window.location.pathname)) window.location.replace("/");
  });
}



// If Vercel ever serves the static 404 fallback before SPA rewrites apply,
// public/404.html redirects here with the original path encoded. Restore it
// before React Router mounts so deep links like /terms and /chat work normally.
(() => {
  try {
    const url = new URL(window.location.href);
    const spaPath = url.searchParams.get("__spa_path");
    if (!spaPath || !spaPath.startsWith("/") || spaPath.startsWith("//")) return;
    const restored = new URL(spaPath, window.location.origin);
    url.searchParams.forEach((value, key) => {
      if (key !== "__spa_path" && !restored.searchParams.has(key)) {
        restored.searchParams.set(key, value);
      }
    });
    window.history.replaceState(
      window.history.state,
      "",
      `${restored.pathname}${restored.search}${url.hash || restored.hash}`,
    );
  } catch {
    /* ignore */
  }
})();

// React Router creates its history index with replaceState when none exists.
// Doing that inside <BrowserRouter>'s render makes the outer TanStack router
// update at the same time. Seed the index before React mounts instead.
(() => {
  try {
    const state = window.history.state;
    if (typeof state?.idx !== "number") {
      window.history.replaceState({ ...(state ?? {}), idx: 0 }, "");
    }
  } catch {}
})();

patchSupabaseAuth();
// Run immediately: preview hosts must unregister an old production worker
// before any route chunk is requested. Registration itself remains deferred
// internally on supported production hosts.
registerAppServiceWorker();

// Defer non-critical global init to after first paint so it never blocks
// the initial React mount / hydration on slow devices.
const runIdle = (fn: () => void) => {
  const ric: any = (window as any).requestIdleCallback;
  if (typeof ric === "function") ric(fn, { timeout: 2000 });
  else setTimeout(fn, 300);
};
runIdle(() => {
  try { installGlobalLinkPrefetch(); } catch {}
  // Page chunks are no longer warmed in bulk: downloading every screen after
  // boot starved the current one on 3G/4G. `@/lib/nextHop` warms only the one
  // or two screens reachable from where the user actually is.
});



// Globally sanitize every toast message so we never leak provider names or
// the raw "Edge Function returned a non-2xx status code" string to users.
(() => {
  const cleanArg = (arg: unknown, isError = false): unknown => {
    if (arg == null) return arg;
    if (typeof arg === "string") {
      return isError ? friendlyUserMessage(arg, arg) : sanitizeErrorMessage(arg);
    }
    if (arg instanceof Error) {
      return isError ? friendlyUserMessage(arg) : sanitizeErrorMessage(arg);
    }
    return arg;
  };
  const wrap = <T extends (...a: any[]) => any>(fn: T, isError = false): T =>
    ((...args: any[]) => {
      args[0] = cleanArg(args[0], isError);
      if (args[1] && typeof args[1] === "object" && "description" in args[1]) {
        args[1] = { ...args[1], description: cleanArg(args[1].description, isError) };
      }
      return fn(...args);
    }) as T;
  const t = sonnerToast as any;
  t.error = wrap(t.error.bind(t), true);
  if (t.warning) t.warning = wrap(t.warning.bind(t), true);
  t.success = wrap(t.success.bind(t));
  if (t.info) t.info = wrap(t.info.bind(t));
  if (t.message) t.message = wrap(t.message.bind(t));
})();

// Only the app.ceyo.si phone surface disables copying outside editable fields.
const removeInteractionPolicy = installAppInteractionPolicy();
if (import.meta.hot) import.meta.hot.dispose(removeInteractionPolicy);

// Report any unhandled error or promise rejection to the admin (best-effort).
let __lastReport = 0;
const __reportThrottled = (err: unknown, source: string) => {
  captureAppError(err, { source });
  const now = Date.now();
  if (now - __lastReport < 2000) return; // throttle bursts
  __lastReport = now;
  void reportError(err, { source });
};

const __IGNORED_BROWSER_NOISE_RE = /ResizeObserver loop completed with undelivered notifications/i;
const __maybeReload = (err: unknown) => {
  return recoverFromChunkLoadError(err);
};

// A tap must never fail silently: an unhandled throw/rejection from any
// page or button surfaces a throttled toast (chunk failures reload instead,
// aborts/cancellations and browser noise stay quiet).
const __showGlobalError = (err: unknown) => {
  const message = globalErrorMessage(err);
  if (!message || !shouldShowGlobalError(message)) return;
  try {
    sonnerToast.error(getUserLang() === "ar-eg" ? authT("somethingWentWrong") : message, { id: "ceyo-global-error" });
  } catch { /* toast host not mounted yet */ }
};
window.addEventListener("error", (e) => {
  const err = e.error ?? e.message;
  if (__IGNORED_BROWSER_NOISE_RE.test(String(err ?? e.message ?? ""))) {
    e.preventDefault();
    return;
  }
  __reportThrottled(err, "window.onerror");
  if (!__maybeReload(err) && e.error) __showGlobalError(err);
});
window.addEventListener("unhandledrejection", (e) => {
  if (__IGNORED_BROWSER_NOISE_RE.test(String(e.reason ?? ""))) return;
  __reportThrottled(e.reason, "unhandledrejection");
  if (!__maybeReload(e.reason)) __showGlobalError(e.reason);
});

// Apply saved user bubble color
const savedBubble = localStorage.getItem("userBubbleColor");
if (savedBubble) document.documentElement.style.setProperty("--user-bubble", savedBubble);

// Global first-tap safety net for touch devices (see lib/tapReliability).
installTapReliability();


// React is about to mount into #root: drop any restored page-snapshot overlay
// so it never double-paints alongside the live app. #root itself is left
// untouched — it carries server-rendered markup that React hydrates.
(() => {
  try {
    document.getElementById("snapshot-preview")?.remove();
    const rootEl = document.getElementById("root");
    rootEl?.removeAttribute("data-snapshot-preview");
    rootEl?.removeAttribute("aria-busy");
  } catch {}
})();
