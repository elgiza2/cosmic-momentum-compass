/**
 * Meta Conversions API (server-side) — audit 5/8, Dec 24 2026; hardened
 * in the CAPI/Purchase/Attribution lane pass the same day.
 *
 * Browser Pixel alone loses conversions to Safari ITP / ad blockers, so
 * Purchase, CompleteRegistration and InitiateCheckout also fire from the
 * server with the SAME event_id the browser used; Meta deduplicates on
 * (event_name, event_id). Purchase fires only from the verified settle
 * transition (webhook/reconcile/Play/Dodo confirm), never from a success
 * redirect, with the order row's real amount/currency — refresh/replay
 * cannot duplicate or inflate it, and the client quote never prices it.
 *
 * Config (server env only, never VITE_):
 *   META_CAPI_ACCESS_TOKEN    — Events Manager system-user token. Without
 *                               it this module is a no-op (logged once per
 *                               process, never alerted: unset is a known
 *                               operator step, not an outage).
 *   META_CAPI_DATASET_ID      — defaults to the documented Ceyo dataset
 *                               1474535754148962 (same id as the browser
 *                               pixel in src/routes/__root.tsx).
 *   META_CAPI_TEST_EVENT_CODE — optional, Events Manager "Test events"
 *                               tab code. Honoured ONLY together with
 *   META_CAPI_TEST_EVENT_UNTIL — ISO timestamp, in the future and at most
 *                               4h ahead. A code without a valid, unexpired
 *                               UNTIL is ignored (event sent as production,
 *                               warned once): a forgotten test code can never
 *                               silently hide real conversions from
 *                               optimisation. Still delete BOTH env vars
 *                               after the test window and redeploy.
 *
 * Privacy/consent: callers must only send when tracking consent is on
 * record for the order/user (see metaIdsFromAttribution — the stored
 * attribution record only exists after consent, and the checkout/signup
 * payloads carry an explicit consent flag captured in the browser where
 * Do-Not-Track is visible). Email and user id are SHA-256 hashed;
 * fbp/fbc come from the stored browser ids / fbclid click id. No raw
 * PII, no token, and no event payload ever reaches the logs: failures
 * log event name/id + Meta's error code only, and the caller raises an
 * ops alert (throttled) so a broken token cannot burn ad budget silently.
 *
 * client_ip_address / client_user_agent are deliberately NOT sent: at
 * webhook time the only IP/UA available is the payment provider's, and
 * sending the wrong visitor's IP hurts match quality more than omitting
 * it. The browser copy carries the real IP/UA; dedup merges the two.
 */
import { createHash } from "node:crypto";

const DEFAULT_DATASET_ID = "1474535754148962";
const GRAPH_VERSION = "v21.0";

export interface MetaCapiEvent {
  eventName: "Purchase" | "CompleteRegistration" | "InitiateCheckout";
  /** Same id the browser pixel sent as eventID (order id for Purchase,
   * signup-<userId> for CompleteRegistration, checkout id for
   * InitiateCheckout). */
  eventId: string;
  value?: number;
  currency?: string;
  contentName?: string;
  /** e.g. "plus-monthly"; sent as content_ids for catalogue matching. */
  contentId?: string;
  email?: string | null;
  /** Ceyo user id; hashed into external_id, never sent raw. */
  externalId?: string | null;
  /** fbclid from stored attribution; becomes fbc = fb.1.<click ms>.<fbclid>. */
  fbclid?: string | null;
  /** ISO time the fbclid landing happened (attribution touch `at`).
   * Meta expects the click time in fbc, not the purchase time. */
  fbclidAt?: string | null;
  /** Raw _fbc cookie value if captured; wins over the fbclid rebuild. */
  fbc?: string | null;
  /** Raw _fbp cookie value if captured. */
  fbp?: string | null;
  eventSourceUrl?: string;
  /** Unix seconds; defaults to now. Meta accepts up to 7 days old. */
  eventTime?: number;
}

export interface MetaIdsFromAttribution {
  /** True only when consent is evidenced by the stored record. */
  consent: boolean;
  fbclid: string | null;
  fbclidAt: string | null;
  fbp: string | null;
  fbc: string | null;
}

const FBP_RE = /^fb\.1\.\d{10,16}\.\d{1,32}$/;
const FBC_RE = /^fb\.1\.\d{10,16}\.[A-Za-z0-9._~%+-]{1,512}$/;
const FBCLID_RE = /^[A-Za-z0-9][A-Za-z0-9._~%+-]{0,511}$/;

/** Validate raw _fbp/_fbc cookie values (client-supplied, never trusted). */
export function sanitizeMetaBrowserIds(raw: unknown): { fbp: string | null; fbc: string | null } {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const fbp = typeof r.fbp === "string" && FBP_RE.test(r.fbp.trim()) ? r.fbp.trim() : null;
  const fbc = typeof r.fbc === "string" && FBC_RE.test(r.fbc.trim()) ? r.fbc.trim() : null;
  return { fbp, fbc };
}

/**
 * Extract consent evidence + Meta click/browser ids from a stored
 * attribution jsonb value (payment_orders.attribution or
 * profiles.attribution). Shape: {first,last} touches (only ever written
 * after consent) optionally merged with {consent:true, fbp, fbc} from
 * the checkout/signup payload. A record with neither consent flag nor
 * touches is NOT consent — the server copy must not fire for a visitor
 * who never accepted tracking (or sent Do-Not-Track).
 */
export function metaIdsFromAttribution(raw: unknown): MetaIdsFromAttribution {
  const empty: MetaIdsFromAttribution = { consent: false, fbclid: null, fbclidAt: null, fbp: null, fbc: null };
  if (!raw || typeof raw !== "object") return empty;
  const r = raw as Record<string, unknown>;
  const touch = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : null);
  const last = touch(r.last);
  const first = touch(r.first);
  // Explicit withdrawal/false always wins over stored touches: a record
  // written before consent was withdrawn must not keep firing CAPI.
  if (r.consent === false) return empty;
  const realTouch = (t: Record<string, unknown> | null) =>
    Boolean(t && Object.values(t).some((v) => typeof v === "string" && v));
  const consent = r.consent === true || realTouch(first) || realTouch(last);
  if (!consent) return empty;
  const pick = (key: string) => {
    for (const t of [last, first]) {
      const v = t?.[key];
      if (typeof v === "string" && v) return { value: v, at: typeof t?.at === "string" ? t.at : null };
    }
    return { value: null as string | null, at: null as string | null };
  };
  const click = pick("fbclid");
  const { fbp, fbc } = sanitizeMetaBrowserIds(r);
  return {
    consent,
    fbclid: click.value && FBCLID_RE.test(click.value) ? click.value : null,
    fbclidAt: click.at,
    fbp,
    fbc,
  };
}

function sha256(value: string): string {
  return createHash("sha256").update(value.trim().toLowerCase()).digest("hex");
}

export function buildCapiPayload(event: MetaCapiEvent, testEventCode?: string) {
  const eventTime = event.eventTime ?? Math.floor(Date.now() / 1000);
  const userData: Record<string, unknown> = {};
  if (event.email && event.email.includes("@")) userData.em = [sha256(event.email)];
  if (event.externalId) userData.external_id = [sha256(event.externalId)];
  const { fbp, fbc } = sanitizeMetaBrowserIds(event);
  if (fbp) userData.fbp = fbp;
  if (fbc) {
    userData.fbc = fbc;
  } else if (event.fbclid && FBCLID_RE.test(event.fbclid)) {
    // fbc timestamp is the CLICK time. Using purchase time (the old
    // behaviour) makes Meta treat a days-old click as fresh and can
    // misattribute; fall back to event time only when unknown.
    const clickMs = event.fbclidAt ? Date.parse(event.fbclidAt) : NaN;
    const tsMs = Number.isFinite(clickMs) && clickMs > 0 ? clickMs : eventTime * 1000;
    userData.fbc = `fb.1.${tsMs}.${event.fbclid}`;
  }
  const customData: Record<string, unknown> = {};
  if (typeof event.value === "number" && Number.isFinite(event.value) && event.value > 0 &&
      event.currency && /^[A-Za-z]{3}$/.test(event.currency)) {
    customData.value = Math.round(event.value * 100) / 100;
    customData.currency = event.currency.toUpperCase();
  }
  if (event.contentName) customData.content_name = event.contentName;
  if (event.contentId) {
    customData.content_ids = [event.contentId];
    customData.content_type = "product";
  }
  if (event.eventName === "Purchase") customData.num_items = 1;
  const payload: Record<string, unknown> = {
    data: [
      {
        event_name: event.eventName,
        event_time: eventTime,
        event_id: event.eventId,
        action_source: "website",
        ...(event.eventSourceUrl ? { event_source_url: event.eventSourceUrl } : {}),
        user_data: userData,
        custom_data: customData,
      },
    ],
  };
  if (testEventCode) payload.test_event_code = testEventCode;
  return payload;
}

let warnedNoToken = false;
let warnedTestCode = false;
let warnedDataset = false;

/** Test code is honoured only inside a short, explicit window so it
 * cannot leak into production by being forgotten in Vercel env. */
export function resolveTestEventCode(
  env: Record<string, string | undefined>,
  nowMs: number = Date.now(),
): string | undefined {
  const code = env.META_CAPI_TEST_EVENT_CODE?.trim();
  if (!code) return undefined;
  const untilMs = env.META_CAPI_TEST_EVENT_UNTIL ? Date.parse(env.META_CAPI_TEST_EVENT_UNTIL) : NaN;
  const valid =
    /^TEST[A-Za-z0-9]{4,32}$/.test(code) &&
    Number.isFinite(untilMs) &&
    untilMs > nowMs &&
    untilMs <= nowMs + 4 * 60 * 60 * 1000;
  if (!valid) {
    if (!warnedTestCode) {
      warnedTestCode = true;
      console.warn("[meta-capi] META_CAPI_TEST_EVENT_CODE ignored: missing/expired/too-far META_CAPI_TEST_EVENT_UNTIL (max 4h) or malformed code; sending as production. Delete both env vars.");
    }
    return undefined;
  }
  return code;
}

/**
 * Fire-and-forget; never throws, never blocks payment settlement.
 * Returns a machine-readable reason so callers can alert on real
 * failures (bad token, Meta rejection) without alerting on the known
 * "token not configured yet" operator step.
 */
export async function sendMetaCapiEvent(
  event: MetaCapiEvent,
  fetchImpl: typeof fetch = fetch,
  env: Record<string, string | undefined> = process.env,
): Promise<{ sent: boolean; reason?: string }> {
  // A Purchase without a real value/currency is worse than none: it
  // teaches value optimisation that buyers are worth ~0. Callers price
  // from the order row, so reaching here means a data bug — surface it.
  if (
    event.eventName === "Purchase" &&
    !(typeof event.value === "number" && Number.isFinite(event.value) && event.value > 0 &&
      event.currency && /^[A-Za-z]{3}$/.test(event.currency))
  ) {
    console.error(`[meta-capi] Purchase ${event.eventId} skipped: missing/invalid value or currency`);
    return { sent: false, reason: "invalid_value_currency" };
  }
  const token = env.META_CAPI_ACCESS_TOKEN?.trim();
  if (!token) {
    if (!warnedNoToken) {
      warnedNoToken = true;
      console.warn("[meta-capi] META_CAPI_ACCESS_TOKEN not set; server events are a no-op");
    }
    return { sent: false, reason: "not_configured" };
  }
  const datasetId = (env.META_CAPI_DATASET_ID || DEFAULT_DATASET_ID).trim();
  if (!/^\d{5,32}$/.test(datasetId)) {
    console.error("[meta-capi] META_CAPI_DATASET_ID is not numeric; event skipped");
    return { sent: false, reason: "invalid_dataset_id" };
  }
  // A mistyped dataset id would silently send every conversion to the
  // wrong dataset. Pin to the documented Ceyo dataset unless an operator
  // explicitly opts into a migration.
  if (datasetId !== DEFAULT_DATASET_ID && env.META_CAPI_ALLOW_DATASET_OVERRIDE !== "1") {
    if (!warnedDataset) {
      warnedDataset = true;
      console.error("[meta-capi] META_CAPI_DATASET_ID differs from the documented Ceyo dataset; event skipped (set META_CAPI_ALLOW_DATASET_OVERRIDE=1 only for a deliberate dataset migration)");
    }
    return { sent: false, reason: "dataset_mismatch" };
  }
  if (!event.eventId?.trim()) return { sent: false, reason: "invalid_event_id" };
  const testEventCode = resolveTestEventCode(env);
  try {
    const res = await fetchImpl(
      `https://graph.facebook.com/${GRAPH_VERSION}/${datasetId}/events`,
      {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify(buildCapiPayload(event, testEventCode)),
        signal: AbortSignal.timeout(5000),
      },
    );
    if (res.ok) {
      console.info(`[meta-capi] ${event.eventName} ${event.eventId} accepted${testEventCode ? " (test event)" : ""}`);
      return { sent: true };
    }
    // Meta error body carries code/subcode/message only — safe to log a
    // truncated copy; it never echoes the token or user_data.
    let detail = "";
    try {
      const body = (await res.json()) as { error?: { code?: unknown; error_subcode?: unknown; message?: unknown } };
      const e = body?.error;
      if (e) detail = ` code=${String(e.code ?? "?")} subcode=${String(e.error_subcode ?? "-")} ${String(e.message ?? "").slice(0, 160)}`;
    } catch { /* non-JSON error body */ }
    console.error(`[meta-capi] ${event.eventName} ${event.eventId} rejected HTTP ${res.status}${detail}`);
    return { sent: false, reason: `http_${res.status}` };
  } catch {
    console.error(`[meta-capi] ${event.eventName} ${event.eventId} network error`);
    return { sent: false, reason: "network_error" };
  }
}
