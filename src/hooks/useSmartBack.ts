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
 *  - double-taps can't navigate twice.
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
let stack: string[] | null = null;
let index = 0;
let lastBack: { key: string; at: number } | null = null;
let registeredNavigate: ((to: number) => void) | null = null;

function syncDepth() {
  setDepth(index + 1);
}

/** True when there is a previous in-app screen to return to. */
export function canGoBackInApp(): boolean {
  return stack ? index > 0 : getDepth() > 1;
}

/** Test-only reset of the module stack. */
export function __resetNavStackForTests() {
  stack = null;
  index = 0;
  lastBack = null;
  registeredNavigate = null;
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
          const { pathname, navigate: nav } = stateRef.current;
          if (canGoBackInApp()) {
            nav(-1);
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
    const key = location.key;
    if (!stack) {
      stack = [key];
      index = 0;
    } else if (stack[index] === key) {
      // Re-render / same entry: nothing moved.
    } else if (navType === "POP") {
      const at = stack.indexOf(key);
      if (at >= 0) {
        index = at;
      } else {
        // Popped to an entry from before this session (or unknown):
        // treat it as a fresh root so back can't leave the app.
        stack = [key];
        index = 0;
      }
    } else if (navType === "REPLACE") {
      stack[index] = key;
    } else {
      // PUSH: drop any forward entries, then append.
      stack = stack.slice(0, index + 1);
      stack.push(key);
      index = stack.length - 1;
    }
    syncDepth();
  }, [location.key, navType]);
}

function claimBack(): boolean {
  const key = stack ? stack[index] : "no-stack";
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
  if (canGoBackInApp()) {
    if (!stack) setDepth(getDepth() - 1);
    if (registeredNavigate) registeredNavigate(-1);
    else window.history.back();
  } else {
    fallback();
  }
}

export function useSmartBack(fallback: string = "/") {
  const navigate = useNavigate();
  return useCallback(() => {
    if (!claimBack()) return;
    if (canGoBackInApp()) {
      if (!stack) setDepth(getDepth() - 1);
      navigate(-1);
    } else {
      navigate(fallback, { replace: true });
    }
  }, [navigate, fallback]);
}

export default useSmartBack;
