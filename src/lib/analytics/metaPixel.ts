/**
 * Meta Pixel funnel events (dataset 1474535754148962, Ceyo business
 * portfolio). The base pixel script lives in src/routes/__root.tsx and
 * fires PageView on every page; this helper fires the conversion events
 * the ad campaigns optimise on. Browser-only and fail-soft: if fbq is
 * blocked or absent, nothing happens and nothing throws. The base pixel
 * only loads after cookie consent, and this helper checks consent before
 * consuming its once-per-browser guard, so an event is not lost forever
 * if the visitor accepts later in the same session.
 */
import { hasTrackingConsent } from "./consent";

// No "StartTrial": the free Plus trial was removed (owner, Dec 23 2026);
// pricing is now the per-tier intro ladder (Plus $1/$2/$6, Pro
// $5/$10/$18, Ultra $10/$20/$36), then regular price.
export type MetaFunnelEvent = "CompleteRegistration" | "Subscribe" | "Purchase" | "InitiateCheckout";

type Fbq = (
  command: string,
  event: string,
  params?: Record<string, unknown>,
  options?: { eventID: string },
) => void;

const firedEvents = new Set<string>();

export function trackMetaEvent(
  event: MetaFunnelEvent,
  opts: {
    /** Stable id used for the once-per-browser guard (e.g. the user id). */
    dedupeKey?: string;
    value?: number;
    currency?: string;
    contentName?: string;
    /** Fire at most once per browser for this dedupeKey (registration). */
    once?: boolean;
    /** Stable idempotency id (order/checkout id), sent as Meta's eventID so
     * a future Conversions API copy of the same event deduplicates. */
    eventId?: string;
  } = {},
) {
  if (typeof window === "undefined" || !hasTrackingConsent()) return;

  const guardKey = `megsy_fbq_${event}:${opts.eventId || opts.dedupeKey || "session"}`;
  if (firedEvents.has(guardKey)) return;
  // Do not consume the guard before the pixel script exists, or the event
  // is lost for the session and can never retry.
  if (typeof (window as unknown as { fbq?: unknown }).fbq !== "function") return;
  try {
    const store = opts.once ? window.localStorage : window.sessionStorage;
    if (store.getItem(guardKey) === "1") return;
    store.setItem(guardKey, "1");
  } catch {}
  firedEvents.add(guardKey);

  const params: Record<string, unknown> = {};
  if (typeof opts.value === "number" && Number.isFinite(opts.value)) params.value = opts.value;
  if (opts.currency) params.currency = opts.currency.toUpperCase();
  if (opts.contentName) params.content_name = opts.contentName;

  try {
    const fbq = (window as unknown as { fbq?: Fbq }).fbq;
    if (opts.eventId) fbq?.("track", event, params, { eventID: opts.eventId });
    else fbq?.("track", event, params);
  } catch {}
}
