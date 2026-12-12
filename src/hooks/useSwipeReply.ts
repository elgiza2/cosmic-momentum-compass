/** @doc Swipe a chat bubble sideways (touch or pen) to reply to it; returns props for the row element. */
import { useRef, type PointerEvent as ReactPointerEvent } from "react";

const TRIGGER = 56; // raw finger travel (px) that arms the reply
const FOLLOW = 64; // 1:1 finger tracking up to here, rubber-band after
const MAX_PULL = 88;
const SNAP = "transform .28s cubic-bezier(.22,1,.36,1)";

/** 1:1 until FOLLOW, then resistance so the row never hits a hard wall. */
export function swipePull(raw: number) {
  if (raw <= 0) return 0;
  if (raw <= FOLLOW) return raw;
  return Math.min(MAX_PULL, FOLLOW + (raw - FOLLOW) * 0.32);
}

type SwipeState<T> = {
  id: number;
  x: number;
  y: number;
  el: HTMLElement;
  item: T;
  rtl: boolean;
  locked: boolean | null;
  ready: boolean;
  raf: number;
  pending: number;
  startT: number;
  lastX: number;
  lastT: number;
  velocity: number; // px/ms in the pull direction
};

export function useSwipeReply<T>(onReply: (item: T) => void) {
  const start = useRef<SwipeState<T> | null>(null);

  const paint = (s: SwipeState<T>) => {
    s.raf = 0;
    const pull = swipePull(s.pending);
    s.el.style.transform = `translate3d(${s.rtl ? -pull : pull}px,0,0)`;
    const ready = s.pending >= TRIGGER;
    if (s.el.dataset.swipeReady === undefined) s.el.dataset.swipeReady = "false";
    if (ready !== s.ready) {
      s.ready = ready;
      s.el.dataset.swipeReady = ready ? "true" : "false";
      if (ready && "vibrate" in navigator) navigator.vibrate(8); // tick as it arms
    }
  };

  const settle = (s: SwipeState<T>) => {
    if (s.raf > 0) cancelAnimationFrame(s.raf);
    delete s.el.dataset.swipeReady;
    s.el.style.transition = SNAP;
    s.el.style.transform = "";
    s.el.style.willChange = "";
    start.current = null;
  };

  return (item: T) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.pointerType === "mouse" || start.current) return; // one finger only
      const el = e.currentTarget;
      start.current = {
        id: e.pointerId ?? 0,
        x: e.clientX,
        y: e.clientY,
        el,
        item,
        rtl: getComputedStyle(el).direction === "rtl", // read once, not per move
        locked: null,
        ready: false,
        raf: 0,
        pending: 0,
        startT: performance.now(),
        lastX: e.clientX,
        lastT: performance.now(),
        velocity: 0,
      };
      el.style.transition = "none";
      el.style.willChange = "transform";
      // Keep tracking even if the finger slides off the row.
      try { el.setPointerCapture?.(e.pointerId); } catch { /* already released */ }
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      const s = start.current;
      if (!s || (e.pointerId ?? 0) !== s.id) return;
      const dx = e.clientX - s.x;
      const dy = e.clientY - s.y;
      if (s.locked === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
        s.locked = Math.abs(dx) > Math.abs(dy) * 1.4;
        if (!s.locked) { settle(s); return; } // vertical scroll wins, cleanly
      }
      if (!s.locked) return;
      const now = performance.now();
      const dt = now - s.lastT;
      if (dt >= 8) { // ignore sub-frame samples; they read as infinite speed
        const v = ((e.clientX - s.lastX) * (s.rtl ? -1 : 1)) / dt;
        s.velocity = s.velocity * 0.6 + v * 0.4; // smoothed flick speed
        s.lastX = e.clientX;
        s.lastT = now;
      }
      s.pending = Math.max(0, s.rtl ? -dx : dx);
      if (!s.raf) { // 60fps, no layout thrash
        s.raf = -1;
        const id = requestAnimationFrame(() => paint(s));
        if (s.raf === -1) s.raf = id;
      }
    },
    onPointerUp: (e?: ReactPointerEvent<HTMLElement>) => {
      const s = start.current;
      if (!s || (e && (e.pointerId ?? 0) !== s.id)) return;
      // Armed by distance, or a quick flick that was clearly heading there.
      const fire = s.locked === true && (s.ready || s.pending >= TRIGGER || (s.pending > 28 && s.velocity > 0.55 && performance.now() - s.startT > 40));
      const item = s.item;
      settle(s);
      if (fire) onReply(item);
    },
    onPointerCancel: () => {
      const s = start.current;
      if (s) settle(s); // cancel never replies, row springs back
    },
  });
}
