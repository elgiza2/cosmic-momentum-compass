/**
 * Warm the voice-call path when a chat opens (Phase 4 fast start): the
 * livekit-client chunk and the voice catalogue load in the background so a
 * call tap goes straight to token + mic. Failures are silent — the call
 * path itself reports real errors.
 */
let preloaded = false;

export function preloadCall(): void {
  if (preloaded || typeof window === "undefined") return;
  preloaded = true;
  const warm = () => {
    void import("@/lib/livekit/livekitCall").catch(() => { preloaded = false; });
    void import("@/lib/audio/voiceClient")
      .then(({ getVoices }) => getVoices())
      .catch(() => {});
  };
  const idle = (window as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback;
  if (idle) idle(warm, { timeout: 3000 });
  else setTimeout(warm, 800);
}
