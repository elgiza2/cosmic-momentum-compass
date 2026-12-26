/**
 * @doc useSmartBack — one shared in-app navigation stack for every back
 * button. Back goes to the actual previous screen the user came from
 * (same target as the browser/phone hardware back), never a hard-coded
 * home/parent push — pushing the parent used to make hardware-back return
 * to the page you just left, trapping the user in a loop.
 *
 * The stack is in-memory and rebuilt from React Router's navigation type
 * (PUSH/POP/REPLACE + location key), so:
 *  - hardware back (POP) moves the pointer back instead of growing depth,
 *  - replace/redirects don't leave a dead entry to bounce back into,
 *  - a reload or deep link starts a fresh stack (depth 1), so back falls
 *    back to the logical parent instead of leaving the app,
 *  - double-taps can't navigate twice,
 *  - consecutive duplicate entries for the SAME screen (a menu/sidebar
 *    tap that pushes /settings/apps while already on /settings/apps)
 *    are skipped in one back, so back never "returns" to the page the
 *    user is already on — the integrations loop the owner reported.
 * sessionStorage depth is kept in sync only for legacy readers.
 */
import { useCallback, useEffect, useRef } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";

const KEY = "megsy:nav-depth";

function getDepth(): number {
  try {
    return Number(sessionStorage.getItem(KEY) || "0") | 0;
  } catch {
    return 0;
  }
}

function setDepth(v: number) {
  try {
    sessionStorage.setItem(KEY, String(Math.max(0, v)));
  } catch {
    /* ignore */
  }
}

// Location keys of the in-app history stack + pointer to the current entry.
// null until the tracker mounts (unit tests / screens rendered standalone).
type NavEntry = { key: string; path: string };
let stack: NavEntry[] | null = null;
let index = 0;
let lastBack: { key: string; at: number } | null = null;
let registeredNavigate: ((to: number) => void) | null = null;

// Surfaces with their own inner navigation stack (the preview shell)
// register here: returning true consumes the Android hardware back
// press (inner back) instead of route back / exit.
export type BackInterceptor = () => boolean;
const backInterceptors = new Set<BackInterceptor>();
let lastInterceptorBackAt = 0;
let lastInterceptorFn: BackInterceptor | null = null;
export function registerBackInterceptor(fn: BackInterceptor): () => void {
  backInterceptors.add(fn);
  return () => { backInterceptors.delete(fn); };
}
export function runBackInterceptors(): boolean {
  // Double-tap hardware back: the first press is consumed by an inner
  // surface (preview stack / call), the second inside 350ms must not
  // fall through to route back / exit before that surface reconciles.
  const now = Date.now();
  if (now - lastInterceptorBackAt < 350 && lastInterceptorFn && backInterceptors.has(lastInterceptorFn)) return true;
  for (const fn of [...backInterceptors].reverse()) {
    try {
      if (fn()) { lastInterceptorBackAt = now; lastInterceptorFn = fn; return true; }
    } catch { /* a broken interceptor must not trap back */ }
  }
  return false;
}

function syncDepth() {
  setDepth(index + 1);
}

/**
 * How many history entries one back must pop to reach a DIFFERENT screen.
 * 0 when there is no previous in-app screen (deep link / reload, or only
 * duplicates of the current screen behind us).
 */
export function backDelta(): number {
  if (!stack) return getDepth() > 1 ? 1 : 0;
  const current = stack[index]?.path;
  for (let i = index - 1; i >= 0; i--) {
    if (stack[i].path !== current) return index - i;
  }
  return 0;
}

/** True when there is a previous in-app screen to return to. */
export function canGoBackInApp(): boolean {
  return backDelta() > 0;
}

/** Test-only reset of the module stack. */
export function __resetNavStackForTests() {
  stack = null;
  index = 0;
  lastBack = null;
  registeredNavigate = null;
  backInterceptors.clear();
  lastInterceptorBackAt = 0;
  lastInterceptorFn = null;
}

/** Track the in-app stack. Call once in App (DeferredRoutes). */
export function useTrackInAppNavigation() {
  const location = useLocation();
  const navType = useNavigationType();
  const navigate = useNavigate();
  useEffect(() => {
    registeredNavigate = (to: number) => navigate(to);
  }, [navigate]);
  // Android hardware back must match the in-app back button: previous
  // screen when there is one, logical parent on a deep-linked subpage,
  // exit only at the root. (Web: the plugin never fires.)
  const stateRef = useRef({ pathname: location.pathname, navigate });
  stateRef.current = { pathname: location.pathname, navigate };
  useEffect(() => {
    let remove: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      try {
        const { App } = await import("@capacitor/app");
        const handle = await App.addListener("backButton", () => {
          if (runBackInterceptors()) return;
          const { pathname, navigate: nav } = stateRef.current;
          const delta = backDelta();
          if (delta > 0) {
            nav(-delta);
          } else if (pathname !== "/" && pathname !== "/index") {
            const parts = pathname.split("/").filter(Boolean);
            nav(parts.length > 1 ? "/" + parts.slice(0, -1).join("/") : "/", { replace: true });
          } else {
            void App.exitApp();
          }
        });
        if (cancelled) void handle.remove();
        else remove = () => void handle.remove();
      } catch {
        /* not a native shell */
      }
    })();
    return () => {
      cancelled = true;
      remove?.();
    };
  }, []);
  useEffect(() => {
    // Inner preview-shell entries ({ceyoDepth}/{ceyoGuard}) share the
    // joint session history: a POP to one is not a route navigation and
    // must not reset the route stack to a fresh root.
    const locState = location.state as { ceyoDepth?: unknown; ceyoGuard?: unknown } | null;
    if (locState && (typeof locState.ceyoDepth === "number" || locState.ceyoGuard)) return;
    const entry: NavEntry = {
      key: location.key,
      path: location.pathname + location.search + location.hash,
    };
    if (!stack) {
      stack = [entry];
      index = 0;
    } else if (stack[index]?.key === entry.key) {
      // Re-render / same entry: nothing moved (path may have been
      // rewritten in place by a replaceState helper — keep it fresh).
      stack[index] = entry;
    } else if (navType === "POP") {
      const at = stack.findIndex((e) => e.key === entry.key);
      if (at >= 0) {
        index = at;
        stack[index] = entry;
      } else {
        // Popped to an entry from before this session (or unknown):
        // treat it as a fresh root so back can't leave the app.
        stack = [entry];
        index = 0;
      }
    } else if (navType === "REPLACE") {
      stack[index] = entry;
    } else {
      // PUSH: drop any forward entries, then append. Duplicates of the
      // current screen are kept (they are real history entries the
      // browser will pop through) — backDelta() skips them in one go.
      stack = stack.slice(0, index + 1);
      stack.push(entry);
      index = stack.length - 1;
    }
    syncDepth();
  }, [location.key, location.pathname, location.search, location.hash, location.state, navType]);
}

function claimBack(): boolean {
  const key = stack ? stack[index]?.key ?? "no-stack" : "no-stack";
  const now = Date.now();
  if (lastBack && lastBack.key === key && now - lastBack.at < 700) return false;
  lastBack = { key, at: now };
  return true;
}

/**
 * Go to the actual previous in-app screen; when there is none (deep link /
 * reload), run `fallback` (which should replace-navigate to the logical
 * parent so hardware back doesn't return to this dead-end entry).
 */
export function backToPrevious(fallback: () => void) {
  if (!claimBack()) return;
  const delta = backDelta();
  if (delta > 0) {
    if (!stack) setDepth(getDepth() - delta);
    if (registeredNavigate) registeredNavigate(-delta);
    else window.history.go(-delta);
  } else {
    fallback();
  }
}

export function useSmartBack(fallback: string = "/") {
  const navigate = useNavigate();
  return useCallback(() => {
    if (!claimBack()) return;
    const delta = backDelta();
    if (delta > 0) {
      if (!stack) setDepth(getDepth() - delta);
      navigate(-delta);
    } else {
      navigate(fallback, { replace: true });
    }
  }, [navigate, fallback]);
}

export default useSmartBack;
