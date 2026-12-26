/** @doc Single source of truth for the Supabase session across the app. */
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { syncPageStateOwner } from "@/lib/pageStateCache";

export type AuthState = {
  authenticated: boolean;
  resolved: boolean;
  userId: string | null;
};

let state: AuthState = { authenticated: false, resolved: false, userId: null };
const stateListeners = new Set<(s: AuthState) => void>();
const eventListeners = new Set<(event: AuthChangeEvent | "INITIAL", session: Session | null) => void>();
let bootstrapped = false;
let lastSession: Session | null = null;
// Set when bootstrap resolved signed-out on a timeout: a session that the
// slow getSession() eventually returns is real and must still publish,
// unless a genuine auth event (sign-out/in) superseded it meanwhile.
let initialTimedOut = false;

/** Marketer referral: remember ?ref=<code>, then link it to the account once signed in. */
let referralBusy = false;
const syncReferral = (session: Session | null) => {
  if (typeof window === "undefined") return;
  void import("@/lib/referrals/rules").then(async ({ cleanRefCode, REF_STORAGE_KEY }) => {
    const fromUrl = cleanRefCode(new URLSearchParams(window.location.search).get("ref"));
    if (fromUrl) localStorage.setItem(REF_STORAGE_KEY, fromUrl);
    const code = cleanRefCode(localStorage.getItem(REF_STORAGE_KEY));
    if (!code || !session || referralBusy) return;
    referralBusy = true;
    try {
      const { attributeReferral } = await import("@/lib/referrals/referral.functions");
      const res = await attributeReferral({ data: { code } });
      if (res?.ok) localStorage.removeItem(REF_STORAGE_KEY);
    } catch { /* retried on the next auth event */ } finally { referralBusy = false; }
  }).catch(() => { /* chunk load failed; retried on the next auth event */ });
};

const hasCachedAccountHint = () => {
  try {
    if (localStorage.getItem("megsy_last_user_id")) return true;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && /^sb-.*-auth-token(\.\d+)?$/.test(k) && localStorage.getItem(k)) return true;
    }
  } catch { /* storage unavailable */ }
  return false;
};

const publish = (event: AuthChangeEvent | "INITIAL", session: Session | null) => {
  if (event !== "INITIAL") initialTimedOut = false;
  // A resolved signed-out answer must drop the cached-account hint, or the
  // next load renders the shell from cache, spaBoot marks welcome seen and
  // /welcome waits 8s for a session that is already known to be gone.
  if (!session && (event === "INITIAL" || event === "SIGNED_OUT")) {
    try { localStorage.removeItem("megsy_last_user_id"); } catch { /* storage unavailable */ }
  }
  // Persist the cached-account hint here, not only in App's event listener:
  // a listener that subscribes after INITIAL resolved never saw the event,
  // so the hint was never written and the next load treated a signed-in
  // user as a first-visit guest (welcome loop / signup bounce).
  if (session?.user?.id) {
    try { localStorage.setItem("megsy_last_user_id", session.user.id); } catch { /* storage unavailable */ }
  }
  lastSession = session;
  if (typeof window !== "undefined") {
    const native = window.MegsyAndroid as unknown as { syncVoiceSession?: (json: string) => void } | undefined;
    try { native?.syncVoiceSession?.(JSON.stringify({ token: session?.access_token ?? "", expires: session?.expires_at ?? 0 })); } catch { /* native session must not block sign-in */ }
  }
  try { syncReferral(session); } catch { /* referral must never block auth */ }
  try { syncPageStateOwner(state.userId, session?.user?.id ?? null); } catch { /* cache sync must never block auth */ }
  try { void import("@/lib/observability/client").then((m) => m.identify(session?.user?.id ?? null)).catch(() => undefined); } catch { /* analytics must never block auth */ }
  state = { authenticated: !!session, resolved: true, userId: session?.user?.id ?? null };
  // One throwing listener must not stop the rest (or Supabase's callback):
  // a single bad subscriber previously froze auth state app-wide.
  stateListeners.forEach((cb) => { try { cb(state); } catch { /* isolated */ } });
  eventListeners.forEach((cb) => { try { cb(event, session); } catch { /* isolated */ } });
};

export const bootstrapAuth = () => {
  if (bootstrapped) return;
  bootstrapped = true;
  supabase.auth.onAuthStateChange((event, session) => publish(event, session));
  const readSession = (attempt: number) => {
    // A hung session read (blocked network) must not leave every protected
    // route on the loading skeleton forever. Retry once; then resolve as
    // signed-out only when there is no cached account to protect — with a
    // cached account the routes already render, and a late session event
    // still lands through onAuthStateChange.
    const timer = setTimeout(() => {
      if (state.resolved) return;
      if (attempt < 1) { readSession(attempt + 1); return; }
      if (!hasCachedAccountHint()) { initialTimedOut = true; publish("INITIAL", null); }
    }, 8_000);
    void supabase.auth.getSession().then(({ data: { session }, error }) => {
      clearTimeout(timer);
      if (error && !session) {
        // Failed read (patchAuth now surfaces it) is not a sign-out. With a
        // cached account, keep routes rendering from cache and retry in the
        // background instead of bouncing a signed-in user to signup.
        if (!state.resolved && hasCachedAccountHint()) {
          setTimeout(() => { if (!state.resolved) readSession(0); }, 15_000);
          return;
        }
        if (!state.resolved) publish("INITIAL", null);
        return;
      }
      if (!state.resolved) publish("INITIAL", session);
      else if (initialTimedOut && session) { initialTimedOut = false; publish("INITIAL", session); }
    }).catch(() => {
      clearTimeout(timer);
      if (!state.resolved && hasCachedAccountHint()) {
        setTimeout(() => { if (!state.resolved) readSession(0); }, 15_000);
        return;
      }
      // No cached account: a failed read must still resolve auth, otherwise
      // every protected route sits on the loading skeleton forever.
      if (!state.resolved) publish("INITIAL", null);
    });
  };
  readSession(0);
};

export const getAuthState = (): AuthState => state;

export const subscribeAuthState = (cb: (s: AuthState) => void) => {
  bootstrapAuth();
  stateListeners.add(cb);
  // Replay the resolved state: subscribing after bootstrap resolved must
  // not leave the caller waiting for an event that already happened.
  if (state.resolved) { try { cb(state); } catch { /* isolated */ } }
  return () => stateListeners.delete(cb);
};

export const subscribeAuthEvents = (
  cb: (event: AuthChangeEvent | "INITIAL", session: Session | null) => void,
) => {
  bootstrapAuth();
  eventListeners.add(cb);
  if (state.resolved) { try { cb("INITIAL", lastSession); } catch { /* isolated */ } }
  return () => eventListeners.delete(cb);
};
