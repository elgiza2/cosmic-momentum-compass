import { cachedOwner } from "@/lib/offlineCache";
import { useEffect, useRef, useState, useTransition, useDeferredValue } from "react";
import { Routes, Navigate, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import PageTransition from "@/components/common/PageTransition";
import { useTrackInAppNavigation } from "@/hooks/useSmartBack";
import { pathForZone } from "@/lib/zoneRouting";
import { prefetchNextHop } from "@/lib/nextHop";
import { prefetchRoute } from "@/lib/routePrefetch";
import { bootstrapAuth, getAuthState, subscribeAuthState } from "@/lib/authStore";

/**
 * B5: a branded skeleton for cold loads. In-app navigation keeps the previous
 * page painted via `DeferredRoutes`, so this only ever shows when there is
 * nothing else on screen (reload / first open) — previously a black screen
 * for up to 30s while a route chunk loaded.
 */
export const LazyFallback = () => (
  <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-background px-6" role="status" aria-label="Loading">
    <div className="text-2xl font-bold tracking-wide">Ceyo</div>
    <div className="w-full max-w-sm space-y-3">
      <div className="ng-shimmer h-5 w-32 rounded bg-muted" />
      <div className="ng-shimmer h-3 w-full rounded bg-muted/70" />
      <div className="ng-shimmer h-3 w-4/5 rounded bg-muted/70" />
      <div className="ng-shimmer h-3 w-3/5 rounded bg-muted/70" />
    </div>
    <div className="text-sm text-muted-foreground">One moment…</div>
  </div>
);

// Route rendering with a deferred location. While the next route's lazy chunk
// (or data) is still loading, React keeps the PREVIOUS page painted instead of
// unmounting it and falling back to an empty Suspense boundary — which is what
// produced the black flash between pages. A thin top progress bar signals the
// pending navigation so the app still feels responsive.
export const DeferredRoutes = ({ children }: { children: React.ReactNode }) => {
  const location = useLocation();
  const navType = useNavigationType();
  const deferredLocation = useDeferredValue(location);
  const isPending = deferredLocation !== location;
  useTrackInAppNavigation();

  // Warm the screens reachable from this one, so the next tap has nothing to
  // download. Runs per navigation and is a no-op on 2G / data-saver.
  useEffect(() => {
    prefetchNextHop(location.pathname);
  }, [location.pathname]);

  useEffect(() => {
    const root = document.documentElement;
    if (isPending) root.setAttribute("data-nav-pending", "true");
    else root.removeAttribute("data-nav-pending");
    return () => root.removeAttribute("data-nav-pending");
  }, [isPending]);

  return (
    <PageTransition location={deferredLocation} navType={navType}>
      <Routes location={deferredLocation}>{children}</Routes>
    </PageTransition>
  );
};


// Next-hop prefetch is the single warm-up scheduler; no independent startup storm.

// New screens start at the top; going back (POP — in-app back button or
// hardware back) restores where the user left that screen.
const scrollByKey = new Map<string, number>();
const rememberScroll = (key: string, top: number) => {
  scrollByKey.delete(key);
  scrollByKey.set(key, top);
  // Bound the map: a long session must not grow it without limit.
  while (scrollByKey.size > 50) {
    const oldest = scrollByKey.keys().next().value;
    if (oldest === undefined) break;
    scrollByKey.delete(oldest);
  }
};
export const ScrollToTop = () => {
  const { pathname, key } = useLocation();
  const navType = useNavigationType();
  useEffect(() => {
    let raf = 0;
    const save = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => rememberScroll(key, window.scrollY));
    };
    window.addEventListener("scroll", save, { passive: true });
    return () => { window.removeEventListener("scroll", save); cancelAnimationFrame(raf); };
  }, [key]);
  useEffect(() => {
    const top = navType === "POP" ? scrollByKey.get(key) ?? 0 : 0;
    window.scrollTo({ top, left: 0, behavior: "auto" });
    // Safety net: clear any stale scroll-locks left behind by dialogs/drawers
    // (Radix/vaul set these on <body>; if a modal was open during navigation
    // the page can arrive with scrolling frozen, especially on mobile).
    const b = document.body;
    if (b.style.overflow === "hidden") b.style.overflow = "";
    if (b.style.position === "fixed") {
      b.style.position = "";
      b.style.top = "";
    }
    if (b.style.touchAction) b.style.touchAction = "";
    if (b.style.pointerEvents === "none") b.style.pointerEvents = "";
    b.removeAttribute("data-scroll-locked");
    const h = document.documentElement;
    if (h.style.overflow === "hidden") h.style.overflow = "";
    if (h.style.touchAction) h.style.touchAction = "";
    if (h.style.pointerEvents === "none") h.style.pointerEvents = "";
    h.classList.remove("lenis-stopped");
  }, [pathname, key, navType]);
  return null;
};

export const InternalLinkInterceptor = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [, startNav] = useTransition();

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;

      const rawHref = anchor.getAttribute("href");
      if (
        !rawHref ||
        rawHref.startsWith("#") ||
        rawHref.startsWith("mailto:") ||
        rawHref.startsWith("tel:") ||
        rawHref.startsWith("javascript:") ||
        anchor.hasAttribute("download") ||
        (anchor.target && anchor.target !== "_self")
      ) {
        return;
      }

      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;

      const nextPath = `${url.pathname}${url.search}${url.hash}`;
      const currentPath = `${location.pathname}${location.search}${location.hash}`;
      if (nextPath === currentPath) return;

      event.preventDefault();
      startNav(() => navigate(nextPath));
    };

    // Warm the destination chunk on first touch/hover-press, ~100ms before
    // the click lands, so the swap itself has nothing left to download.
    const onPointerDown = (event: PointerEvent) => {
      const anchor = (event.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || (anchor.target && anchor.target !== "_self")) return;
      try {
        const url = new URL(anchor.href, window.location.href);
        if (url.origin === window.location.origin) prefetchRoute(url.pathname);
      } catch { /* malformed href: click handler will ignore it too */ }
    };
    document.addEventListener("pointerdown", onPointerDown, { passive: true });
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("click", onClick);
    };
  }, [location.hash, location.pathname, location.search, navigate, startNav]);

  return null;
};

export const ProtectedRoute = ({ children, guestEntry }: { children: React.ReactNode; guestEntry?: string }) => {
  bootstrapAuth();
  const [state, setState] = useState(getAuthState);

  useEffect(() => {
    setState(getAuthState());
    const unsubscribe = subscribeAuthState(setState);
    return () => {
      unsubscribe();
    };
  }, []);

  const location = useLocation();
  const navigate = useNavigate();
  // MFA gate for every entry path, not just fresh AuthPage sign-in:
  // a restored aal1 session, Telegram auto-login or an OAuth return must
  // complete the challenge instead of landing in an app whose API routes
  // (correctly) reject the aal1 token. Dynamic import keeps the check
  // out of the route-helper chunk until an authenticated route mounts.
  const mfaCheckedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!state.resolved || !state.authenticated || !state.userId) return;
    if (mfaCheckedFor.current === state.userId) return;
    mfaCheckedFor.current = state.userId;
    let cancelled = false;
    const returnTo = `${location.pathname}${location.search}${location.hash}`;
    void import("@/lib/mfa")
      .then(({ getMfaRedirect }) => getMfaRedirect(returnTo))
      .then((mfaPath) => { if (!cancelled && mfaPath) navigate(mfaPath, { replace: true }); })
      .catch(() => { /* server gate still rejects aal1 API calls */ });
    return () => { cancelled = true; };
    // location is read once per account, not per navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.resolved, state.authenticated, state.userId, navigate]);
  const [slowAuth, setSlowAuth] = useState(false);
  useEffect(() => {
    if (state.resolved) { setSlowAuth(false); return; }
    const timer = setTimeout(() => setSlowAuth(true), 10_000);
    return () => clearTimeout(timer);
  }, [state.resolved]);

  // A returning account opens instantly from its cached screens; if the session
  // turns out to be gone, resolution below redirects to sign-in.
  if (!state.resolved && cachedOwner()) return <>{children}</>;
  if (!state.resolved) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background px-6">
        <div className="w-full max-w-sm space-y-3" aria-label="Loading your session" role="status">
          <div className="ng-shimmer h-5 w-32 rounded bg-muted" />
          <div className="ng-shimmer h-3 w-full rounded bg-muted/70" />
          <div className="ng-shimmer h-3 w-4/5 rounded bg-muted/70" />
          {slowAuth && (
            <div className="space-y-3 pt-2 text-center">
              <p role="alert" className="text-sm text-muted-foreground">التحميل طول شوية. اتأكد من النت وجرّب تاني.</p>
              <button type="button" onClick={() => window.location.reload()} className="min-h-11 rounded-lg bg-primary px-6 py-2.5 text-sm font-medium text-primary-foreground">جرّب تاني</button>
            </div>
          )}
        </div>
      </div>
    );
  }
  if (!state.authenticated) {
    const returnTo = `${location.pathname}${location.search}${location.hash}`;
    if (guestEntry) {
      // Guests go to the guest entry (signup; first visits already rewrote
      // "/" to /welcome in spaBoot). Never bounce them to /pricing: that
      // page's Start buttons lead back to /welcome and "/", so a guest —
      // above all one with a stale cached session — looped
      // / -> /pricing -> /welcome -> / -> /pricing without ever reaching
      // signup or chat (Dec 24, 2026).
      // A deep link must survive signup: /settings/plans?order=…,
      // /library, /g/<user>, /?plan=… etc. carry a redirect back to
      // themselves (AuthPage only follows safe internal paths). The bare
      // home/auth entries need none — post-auth already lands home, and a
      // redirect to an auth path would loop.
      const bareEntry = returnTo === "/" || returnTo === "/index" || /^\/(auth|login|signin|signup|register)(\?|#|$)/.test(returnTo);
      const target = bareEntry || /[?&]redirect=/.test(guestEntry)
        ? guestEntry
        : `${guestEntry}${guestEntry.includes("?") ? "&" : "?"}redirect=${encodeURIComponent(returnTo)}`;
      return <Navigate to={target} replace />;
    }
    const authPath = pathForZone("/auth", location.pathname);
    return <Navigate to={`${authPath}?redirect=${encodeURIComponent(returnTo)}`} replace />;
  }
  return <>{children}</>;
};
