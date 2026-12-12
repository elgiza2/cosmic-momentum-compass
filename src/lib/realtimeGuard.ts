/**
 * Phase 7 realtime/polling guards: coalesce bursts of postgres_changes into
 * one refetch, and back polling off exponentially while it keeps failing or
 * finding nothing — instead of a fixed hot interval forever.
 */

/** Trailing debounce with a max-wait cap so a steady stream still refreshes. */
export function debounced(fn: () => void, waitMs = 400, maxWaitMs = 2_000) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let firstAt = 0;
  const run = () => { timer = undefined; firstAt = 0; fn(); };
  const call = () => {
    const now = Date.now();
    if (!firstAt) firstAt = now;
    if (timer) clearTimeout(timer);
    const delay = Math.min(waitMs, Math.max(0, maxWaitMs - (now - firstAt)));
    timer = setTimeout(run, delay);
  };
  call.cancel = () => { if (timer) clearTimeout(timer); timer = undefined; firstAt = 0; };
  return call;
}

/** Next poll delay: base while useful, doubling (capped) while idle/failing. */
export function nextPollDelay(baseMs: number, idleStreak: number, capMs = 120_000): number {
  const streak = Math.max(0, Math.min(10, Math.floor(idleStreak) || 0));
  return Math.min(capMs, baseMs * 2 ** streak);
}
