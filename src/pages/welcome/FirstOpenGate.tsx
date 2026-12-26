import { useEffect, useState } from "react";
// Hamza (Dec 25, 2026): full-preview.html is the ready file — put it
// directly as-is. It is copied byte-for-byte to ceyo-full-preview.html and
// rendered untouched; the only wiring added is the bridge below, which
// sends its "Log in or sign up" step to our real signup page
// (/auth?mode=signup, AuthPage untouched) instead of the preview's mock
// signup/app screens, preserving plan/ref/UTM/fbclid.
import fullPreviewHtml from "./ceyo-full-preview.html?raw";
import { getAuthState, subscribeAuthState } from "@/lib/authStore";
import { plansPathFromSearch, signupPathFromSearch } from "@/lib/welcomeGate";

/** Seen flag for the approved 2026-12-25 first-open screen. spaBoot bumps
 *  first visits to /welcome until this is set; visitors who only saw the
 *  old tour (megsy_seen_welcome_v2 / ceyo.welcome.v1) see the new screen
 *  once, and returning guests who finished it skip straight to signup. */
export const FIRST_OPEN_SEEN_KEY = "megsy_seen_welcome_v3";

const hasSeenFirstOpen = () => {
  try { return !!localStorage.getItem(FIRST_OPEN_SEEN_KEY); } catch { return false; }
};

/** A cached session hint (last user id / stored token), not proof of
 *  sign-in: an expired or revoked session leaves both behind, and treating
 *  the hint as signed-in bounced /welcome -> "/" -> guest entry in a loop
 *  with the pricing page's Start buttons (Dec 24, 2026). Same guard the
 *  old WelcomeGate used. */
const hasCachedSession = () => {
  try {
    // OAuth/magic-link return in flight: wait for the exchange instead of
    // deciding "guest" and redirecting to signup without the hash tokens.
    if (/access_token=|refresh_token=/.test(window.location.hash)) return true;
    if (new URLSearchParams(window.location.search).has("code")) return true;
    if (localStorage.getItem("megsy_last_user_id")) return true;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && /^sb-.*-auth-token(\.\d+)?$/.test(k) && localStorage.getItem(k)) return true;
    }
  } catch { /* storage unavailable */ }
  return false;
};

/** How long a cached-session visit waits for auth to resolve before it is
 *  treated as a guest, so a hung session read cannot blank /welcome. */
export const FIRST_OPEN_AUTH_WAIT_MS = 8_000;

/**
 * First-open showcase for signed-out visitors only (spaBoot rewrites the
 * first signed-out visit of / to /welcome; landing Start CTAs land here
 * too). Shared by both routers: the TanStack /welcome route
 * (src/routes/welcome.tsx) and the in-SPA /welcome route
 * (src/routes-app/AppRoutes.tsx) render this same gate, so the two can
 * never drift. Signed-in users never see it: they go home — or to their
 * chosen plan — where normal routing (including the profile /onboarding
 * gate) takes over. The last button continues to our existing signup page
 * (/auth?mode=signup, AuthPage untouched), preserving allowlisted
 * plan/interval/ref params.
 */
export function FirstOpenGate() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const search = window.location.search;
    let decided = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const decide = (signedIn: boolean) => {
      if (decided) return;
      decided = true;
      if (timer) clearTimeout(timer);
      if (signedIn) { window.location.replace(plansPathFromSearch(search) ?? "/"); return; }
      if (hasSeenFirstOpen()) { window.location.replace(signupPathFromSearch(search)); return; }
      setShow(true);
    };
    const auth = getAuthState();
    if (auth.resolved) { decide(!!auth.userId); return; }
    // Unresolved: subscribe (this also bootstraps auth on the standalone
    // /welcome route). A real session that lands late still goes home —
    // or to the chosen plan — instead of staying on the showcase.
    const unsub = subscribeAuthState((s) => {
      if (!s.resolved) return;
      if (!decided) decide(!!s.userId);
      else if (s.userId) window.location.replace(plansPathFromSearch(search) ?? "/");
    });
    if (hasCachedSession()) {
      // Possibly signed in: wait for the real answer, but only so long.
      timer = setTimeout(() => decide(false), FIRST_OPEN_AUTH_WAIT_MS);
    } else {
      // No cached session: guest entry must not wait on a slow session read.
      decide(false);
    }
    return () => { unsub(); if (timer) clearTimeout(timer); };
  }, []);

  if (!show) return null;
  const signupPath = signupPathFromSearch(window.location.search);
  const bridge = `<script>addEventListener("message",function(e){if(e.origin!==location.origin&&e.origin!=="null")return;if(e.data!=="ceyo-signup")return;try{localStorage.setItem(${JSON.stringify(FIRST_OPEN_SEEN_KEY)},"1");localStorage.setItem("ceyo.welcome.v1","1");localStorage.setItem("megsy_seen_welcome_v2","1")}catch(err){}window.top.location.assign(${JSON.stringify(signupPath)});});</script>`;
  const html = fullPreviewHtml.includes("</body>")
    ? fullPreviewHtml.replace("</body>", () => `${bridge}</body>`)
    : fullPreviewHtml + bridge;
  return (
    <iframe
      title="Ceyo"
      srcDoc={html}
      style={{ display: "block", width: "100%", height: "100dvh", border: 0, background: "#fcfcfc" }}
    />
  );
}
