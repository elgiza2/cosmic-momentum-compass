/** @doc Phase 3 stability primitives shared by bot chat, people chat and calls:
 *  bounded network waits, double-tap guards, stream-event coalescing, long-chat
 *  render windows, author-label rules and the quiet usage warning. Pure and
 *  unit-tested; UI components wire them to real state. */

export class TimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TimeoutError";
  }
}

/** Race a promise against a wall-clock budget. The underlying work is not
 *  cancelled (callers that can abort pass a signal too), but the UI never
 *  waits silently forever. */
export function withTimeout<T>(work: PromiseLike<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(message)), ms);
  });
  return Promise.race([Promise.resolve(work), timeout]).finally(() => clearTimeout(timer));
}

/** fetch with a hard deadline, composed with the caller's own signal. */
export async function fetchWithTimeout(
  input: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<Response> {
  const { timeoutMs = 20_000, signal, ...rest } = init;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(new TimeoutError("The request timed out. Check your connection and try again.")), timeoutMs);
  const onAbort = () => ctl.abort(signal?.reason);
  if (signal?.aborted) ctl.abort(signal.reason);
  else signal?.addEventListener("abort", onAbort, { once: true });
  try {
    return await fetch(input, { ...rest, signal: ctl.signal });
  } catch (error) {
    if (ctl.signal.aborted && ctl.signal.reason instanceof TimeoutError) throw ctl.signal.reason;
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

/** Synchronous double-tap guard: the second call with the same key while the
 *  first is in flight (or inside `windowMs`) is dropped, never queued. */
export function createTapGuard(windowMs = 700) {
  const last = new Map<string, number>();
  const busy = new Set<string>();
  return {
    /** Returns true when this tap may proceed. */
    claim(key: string, now = Date.now()): boolean {
      if (busy.has(key)) return false;
      const prev = last.get(key) ?? 0;
      if (now - prev < windowMs) return false;
      last.set(key, now);
      return true;
    },
    /** Claim + hold until the returned release runs (async actions). */
    claimAsync(key: string, now = Date.now()): (() => void) | null {
      // Busy-only: once the action settles (even in failure) the user may
      // immediately retry — the time window is for fire-and-forget taps.
      if (busy.has(key)) return null;
      last.set(key, now);
      busy.add(key);
      return () => busy.delete(key);
    },
    isBusy: (key: string) => busy.has(key),
  };
}
export type TapGuard = ReturnType<typeof createTapGuard>;

/** Coalesces bursty stream updates into one flush per animation frame (or a
 *  short timer where rAF is unavailable), so token streams cannot re-render
 *  the chat dozens of times per frame. */
export function createFrameCoalescer<T>(flush: (items: T[]) => void) {
  let queue: T[] = [];
  let scheduled = 0;
  const run = () => {
    scheduled = 0;
    const items = queue;
    queue = [];
    if (items.length) flush(items);
  };
  return {
    push(item: T) {
      queue.push(item);
      if (scheduled) return;
      scheduled = typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(run)
        : (setTimeout(run, 16) as unknown as number);
    },
    flushNow() {
      if (scheduled) {
        if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(scheduled);
        clearTimeout(scheduled);
        scheduled = 0;
      }
      run();
    },
    dispose() {
      if (scheduled) {
        if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(scheduled);
        clearTimeout(scheduled);
        scheduled = 0;
      }
      queue = [];
    },
    get pending() { return queue.length; },
  };
}

/** Long-chat render window: only the newest `size` bubbles mount; scrolling
 *  near the top widens the window backwards. `start` is an index into the
 *  full list so new arrivals never push the reader's place out of the DOM. */
export const CHAT_WINDOW_SIZE = 60;
export function initialWindowStart(total: number, size = CHAT_WINDOW_SIZE): number {
  return Math.max(0, total - size);
}
export function expandWindowStart(start: number, size = CHAT_WINDOW_SIZE): number {
  return Math.max(0, start - size);
}
/** Keep the window valid when the list shrinks (delete, session switch). */
export function clampWindowStart(start: number, total: number, size = CHAT_WINDOW_SIZE): number {
  if (total <= size) return 0;
  return Math.min(Math.max(0, start), total - 1);
}

/** Bot name above a bubble: never in a one-bot chat (header + avatar carry
 *  identity); in groups only when the speaker actually changes. */
export function shouldShowAuthor(opts: {
  isGroup: boolean;
  speakerId?: string | null;
  prevRole?: "user" | "agent" | null;
  prevSpeakerId?: string | null;
}): boolean {
  if (!opts.isGroup) return false;
  if (opts.prevRole !== "agent") return true;
  return (opts.speakerId ?? null) !== (opts.prevSpeakerId ?? null);
}

/** Quiet, non-blocking usage heads-up: real data only, 80% up to (not
 *  including) exhaustion, which has its own blocking message. */
export function shouldWarnUsage(percent: number | null | undefined): boolean {
  return typeof percent === "number" && Number.isFinite(percent) && percent >= 80 && percent < 100;
}

/** Only the user's own, not-yet-deleted messages can be edited or deleted.
 *  Bot replies and other people's messages never qualify. */
export function canMutateOwnMessage(opts: {
  role: "user" | "agent";
  deleted?: boolean;
  failed?: boolean;
  messageId?: string | null;
}): boolean {
  return opts.role === "user" && !opts.deleted && !opts.failed && Boolean(opts.messageId);
}

/** Exponential reconnect delay with a ceiling (stream / realtime resume). */
export function reconnectDelayMs(attempt: number, base = 1000, cap = 15_000): number {
  return Math.min(base * 2 ** Math.max(0, attempt), cap);
}

/** A saved accent from an older build must never paint the app blue again. */
export function isBlueAccent(value: string | null | undefined): boolean {
  if (!value) return false;
  const v = value.trim().toLowerCase();
  if (v === "telegram" || v === "blue" || v === "ocean") return true;
  const hex = /^#?([0-9a-f]{6})$/.exec(v);
  if (!hex) return false;
  const n = parseInt(hex[1], 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return b > 140 && b > r + 40 && b >= g;
}
