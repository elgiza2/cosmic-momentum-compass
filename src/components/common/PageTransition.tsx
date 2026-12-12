import { useEffect, useRef, type ReactNode } from "react";
import type { Location } from "react-router-dom";
import { getAuthState } from "@/lib/authStore";
import { readPageState, writePageState } from "@/lib/pageStateCache";

/**
 * PageTransition — wraps route content.
 *
 * It deliberately does NOT re-key or animate the route container. Re-keying
 * unmounted and rebuilt the whole page on every section change, and the
 * container-level fade replayed on top of it — together they read as a full
 * browser refresh on every navigation. Navigation is now a plain swap; pages
 * keep their own local animations.
 */
/** Direction of travel: back (POP) slides from the start side, forward
 *  (PUSH/REPLACE) from the end side — the native-app convention. Pure so
 *  the mapping is unit-testable without a router. */
export const navSlideOffset = (navType?: string, rtl = false): number => {
  const back = navType === "POP";
  const x = back ? -14 : 14;
  return rtl ? -x : x;
};

const PageTransition = ({
  children,
  location,
  navType,
}: {
  children: ReactNode;
  location?: Location;
  navType?: string;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const prevPath = useRef<string | undefined>(undefined);
  // Clean directional enter: WAAPI on the existing wrapper — no re-key, no
  // remount, no reflow, transform/opacity only. Skips first paint (no
  // refresh-like replay), same-path updates, and reduced-motion users.
  useEffect(() => {
    const path = location?.pathname;
    const prev = prevPath.current;
    prevPath.current = path;
    const el = ref.current;
    if (!el || !path || prev === undefined || prev === path) return;
    if (typeof el.animate !== "function") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const rtl = document.documentElement.dir === "rtl";
    const x = navSlideOffset(navType, rtl);
    el.animate(
      [
        { opacity: 0.35, transform: `translate3d(${x}px, 0, 0)` },
        { opacity: 1, transform: "translate3d(0, 0, 0)" },
      ],
      { duration: 190, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "none" },
    );
  }, [location?.pathname, navType]);
  useEffect(() => {
    const root = ref.current, path = location?.pathname;
    const owner = getAuthState().userId;
    if (!root || !path || location?.search || !owner) return;
    let scroller: HTMLElement | null = null;
    let frame: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = () => { if (scroller && getAuthState().userId === owner) writePageState(owner, path, { ...readPageState(owner, path), scrollTop: scroller.scrollTop }); };
    const onScroll = () => { clearTimeout(timer); timer = setTimeout(save, 200); };
    const attach = () => {
      const next = root.querySelector<HTMLElement>(".ceyo-scroll, .gx-apps-scroll, .hub-home-scroll, .subscription-content");
      if (next === scroller) return;
      if (frame !== undefined) cancelAnimationFrame(frame);
      clearTimeout(timer);
      save();
      scroller?.removeEventListener("scroll", onScroll);
      scroller = next;
      if (!next) return;
      const cached = readPageState(owner, path);
      frame = requestAnimationFrame(() => {
        if (getAuthState().userId === owner && cached?.scrollTop !== undefined) next.scrollTop = cached.scrollTop;
      });
      next.addEventListener("scroll", onScroll, { passive: true });
    };
    // Auth gates and lazy pages can insert/replace the scroller after this
    // effect. Coalesce mutation bursts: chat streaming mutates the DOM many
    // times a second, and re-scanning the whole subtree for every mutation
    // was a steady main-thread tax (lag) on every screen. Once a scroller is
    // attached, re-checks are throttled hard; it only changes on navigation.
    let queued = false;
    let lastAttach = 0;
    const schedule = () => {
      if (queued) return;
      queued = true;
      const wait = scroller ? Math.max(0, 500 - (Date.now() - lastAttach)) : 0;
      setTimeout(() => {
        queued = false;
        lastAttach = Date.now();
        attach();
      }, wait);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    attach();
    return () => {
      observer.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
      clearTimeout(timer);
      scroller?.removeEventListener("scroll", onScroll);
      save();
    };
  }, [location?.pathname, location?.search]);
  return <div ref={ref} className="min-h-dvh">{children}</div>;
};

export default PageTransition;
