/**
 * @doc Browser observability: Mixpanel (site/clicks/funnel) + mirrors into
 * GTM dataLayer and Microsoft Clarity tags. Sentry + web-vitals boot in
 * spaBoot.ts; this module adds the product-analytics layer on top.
 *
 * No SDK dependency: Mixpanel's HTTP ingestion API is a single POST, so the
 * initial bundle pays ~0 for analytics. Everything is fail-soft, batched,
 * and a no-op until VITE_MIXPANEL_TOKEN is set (project token is public by
 * design). Opt-in only: nothing is recorded before the visitor accepts
 * optional tracking in the cookie banner (src/lib/analytics/consent.ts);
 * Do-Not-Track always wins.
 */
import { OBS_EVENTS, normalizePath, sanitizeProps, type ObsEvent } from "./events";
import { COOKIES_ACCEPTED_EVENT, COOKIES_REJECTED_EVENT, hasTrackingConsent } from "@/lib/analytics/consent";
import { attributionEventProps, captureAttribution, clearAttribution } from "@/lib/analytics/attribution";

/** Funnel events that carry campaign attribution (first/last touch). */
const ATTRIBUTED_EVENTS: ReadonlySet<string> = new Set([
  OBS_EVENTS.signupCompleted,
  OBS_EVENTS.firstTask,
  OBS_EVENTS.checkoutStarted,
  OBS_EVENTS.paymentCompleted,
  OBS_EVENTS.planViewed,
]);

type Queued = { event: string; properties: Record<string, unknown> };

let queue: Queued[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let distinctId: string | null = null;
let started = false;
let lastPageView: { path: string; at: number } | null = null;

function token(): string {
  return (import.meta.env.VITE_MIXPANEL_TOKEN as string | undefined)?.trim() || "";
}

function optedOut(): boolean {
  return !hasTrackingConsent();
}

function anonId(): string {
  try {
    const key = "ceyo_anon_id";
    const existing = localStorage.getItem(key);
    if (existing) return existing;
    const fresh = crypto.randomUUID();
    localStorage.setItem(key, fresh);
    return fresh;
  } catch {
    return "anon";
  }
}

function flush(useBeacon = false) {
  // Consent may have been withdrawn after queueing: never send then.
  if (optedOut()) { queue = []; return; }
  if (!queue.length) return;
  const batch = queue.splice(0, 50);
  const t = token();
  if (!t) return;
  const body = JSON.stringify(batch);
  const url = "https://api.mixpanel.com/track?ip=0";
  try {
    if (useBeacon && "sendBeacon" in navigator) {
      navigator.sendBeacon(url, new Blob([body], { type: "application/json" }));
    } else {
      void fetch(url, {
        method: "POST",
        body,
        keepalive: true,
        headers: { "content-type": "application/json" },
      }).catch(() => undefined);
    }
  } catch {
    /* analytics must never break the app */
  }
  // Batches cap at 50; a remainder must not strand until the next event.
  if (queue.length && !timer) timer = setTimeout(() => { timer = null; flush(); }, 1000);
}

/** Record one product event into every configured sink. Fail-soft. */
export function track(event: ObsEvent | string, props?: Record<string, unknown>, insertId?: string) {
  try {
    if (typeof window === "undefined" || optedOut()) return;
    const clean = sanitizeProps(props);
    // Campaign dimensions ride the funnel events only; captureAttribution
    // already sanitized them and returns nothing without consent.
    if (ATTRIBUTED_EVENTS.has(String(event))) Object.assign(clean, attributionEventProps());
    const path = normalizePath(location.pathname);
    // spaBoot and PageViewTracker can both report the initial route. Count
    // one page view per path in a short window; later revisits still count.
    if (event === OBS_EVENTS.pageView) {
      const now = Date.now();
      if (lastPageView?.path === path && now - lastPageView.at < 2000) return;
      lastPageView = { path, at: now };
    }
    // GTM mirror (GTM-NBZ77LRT already loaded in __root.tsx).
    const w = window as unknown as { dataLayer?: Record<string, unknown>[]; clarity?: (...a: unknown[]) => void };
    w.dataLayer?.push({ event: `ceyo_${event}`, ...clean, path });
    // GA4 canonical names alongside ceyo_* so GA4/Ads conversions configured
    // on sign_up / begin_checkout / purchase / appsumo_redeem actually fire.
    const GA4: Record<string, string> = { signup_completed: "sign_up", checkout_started: "begin_checkout", payment_completed: "purchase", appsumo_redeem: "appsumo_redeem" };
    const ga4 = GA4[String(event)];
    if (ga4) {
      const amount = typeof clean.amount === "number" ? clean.amount : typeof clean.value === "number" ? clean.value : undefined;
      // Checkout passes tier, AppSumo passes plan; GA4 items need either.
      const itemId = clean.tier ? `${clean.tier}-${clean.interval ?? "monthly"}` : clean.plan ? String(clean.plan) : undefined;
      // transaction_id is the bare order id (GA4 dedupes purchase on it;
      // the Mixpanel $insert_id "payment:<orderId>" prefix must not leak
      // in, or the same order under two spellings counts twice).
      const rawTx = clean.order_id || clean.payment_id || (insertId?.startsWith("payment:") ? insertId.slice("payment:".length) : undefined);
      // A GA4 purchase without positive value/currency/transaction_id
      // teaches value optimisation ~0 and cannot dedupe — never push it.
      // Once per transaction_id per browser (refresh/reopen safe).
      const currency = clean.currency ? String(clean.currency).toUpperCase() : "";
      let ga4Once = true;
      if (ga4 === "purchase") {
        if (!(typeof amount === "number" && amount > 0 && /^[A-Z]{3}$/.test(currency) && rawTx)) ga4Once = false;
        else {
          try {
            const guard = `ceyo_ga4_purchase:${String(rawTx)}`;
            if (localStorage.getItem(guard) === "1") ga4Once = false;
            else localStorage.setItem(guard, "1");
          } catch { /* storage unavailable: GA4 transaction_id still dedupes */ }
        }
      }
      if (ga4Once) w.dataLayer?.push({ event: ga4, ...(amount !== undefined ? { value: amount } : {}), ...(currency ? { currency } : {}), ...(itemId ? { items: [{ item_id: itemId, item_name: `Ceyo ${clean.tier ?? clean.plan}`, ...(typeof amount === "number" && amount > 0 ? { price: amount, quantity: 1 } : {}) }] } : {}), ...((ga4 === "purchase" || ga4 === "appsumo_redeem") && rawTx ? { transaction_id: String(rawTx) } : {}), path });
    }
    // Clarity custom tag so heatmaps/recordings can be filtered by funnel step.
    try {
      w.clarity?.("set", "ceyo_event", String(event));
    } catch {
      /* ignore */
    }
    if (!token()) return;
    queue.push({
      event: String(event),
      properties: {
        // Clean props first: distinct_id/time/$insert_id in props must
        // never override identity or the deterministic dedupe id shared
        // with the server copy of the same funnel event.
        ...clean,
        token: token(),
        distinct_id: distinctId || anonId(),
        time: Math.floor(Date.now() / 1000),
        $insert_id: insertId || crypto.randomUUID(),
        path,
        host: location.hostname,
      },
    });
    if (queue.length >= 20) flush();
    else if (!timer) timer = setTimeout(() => { timer = null; flush(); }, 4000);
  } catch {
    /* ignore */
  }
}

/** Fire a funnel event at most once per browser for a stable key
 * (signup/first-task per account). Fail-soft like track(). */
export function trackOnce(event: ObsEvent | string, key: string, props?: Record<string, unknown>) {
  // Do not consume the once-guard while opted out or before the sink is
  // configured, or the funnel event is lost forever.
  // GTM/dataLayer needs no Mixpanel token: do not gate the whole event on it
  // (signup was invisible to GTM when VITE_MIXPANEL_TOKEN was unset).
  if (typeof window === "undefined" || optedOut()) return;
  try {
    const guard = `ceyo_obs_once_${event}:${key}`;
    if (localStorage.getItem(guard) === "1") return;
    localStorage.setItem(guard, "1");
  } catch { /* storage unavailable: still record the event */ }
  // Same $insert_id the server funnel-once sender uses (event:userId),
  // so client+server copies of signup/first_task dedupe in Mixpanel
  // instead of double-counting.
  track(event, props, `${event}:${key}`);
}

/** Attach the signed-in user id (uuid only, never email/name) and merge
 * the pre-login anonymous profile into it exactly once, so the funnel
 * (landing -> signup -> first task -> payment) is one person in Mixpanel
 * instead of an anon profile plus a user profile. Consent/token gated
 * like every send; a different account on the same browser rotates the
 * anon id instead of merging two people. */
export function identify(userId: string | null) {
  const next = userId && /^[0-9a-f-]{36}$/i.test(userId) ? userId : null;
  if (next && next !== distinctId && typeof window !== "undefined" && !optedOut() && token()) {
    try {
      const mergedFor = localStorage.getItem("ceyo_identified_for");
      if (mergedFor && mergedFor !== next) {
        localStorage.removeItem("ceyo_anon_id");
        localStorage.removeItem("ceyo_identified_for");
      }
      if (localStorage.getItem("ceyo_identified_for") !== next) {
        const anon = anonId();
        if (anon !== next) {
          queue.push({
            event: "$identify",
            properties: {
              token: token(),
              distinct_id: next,
              $anon_distinct_id: anon,
              time: Math.floor(Date.now() / 1000),
              $insert_id: `identify:${next}`,
            },
          });
          localStorage.setItem("ceyo_identified_for", next);
          if (!timer) timer = setTimeout(() => { timer = null; flush(); }, 1000);
        }
      }
    } catch { /* storage unavailable: distinct_id switch still applies */ }
  }
  distinctId = next;
}

/**
 * Click + frustration signals: every meaningful click (button/link/[data-track])
 * with a bounded label, rage clicks (3+ rapid clicks on one spot) and dead
 * clicks (click on non-interactive element with no DOM change) — the signals
 * Clarity shows visually, here as queryable Mixpanel events.
 */
export function initClickTracking() {
  if (started || typeof document === "undefined") return;
  started = true;
  let last: { x: number; y: number; t: number; n: number } | null = null;
  document.addEventListener(
    "click",
    (e) => {
      try {
        const target = e.target as Element | null;
        const el = target?.closest?.("button,a,[role='button'],[data-track]") as HTMLElement | null;
        const path = normalizePath(location.pathname);
        if (el) {
          // Never send visible text: bot/chat/profile names can appear in
          // clickable rows. Explicit tracking ids and aria labels are the
          // only labels allowed to leave the browser.
          const rawLabel = el.getAttribute("data-track") || el.tagName.toLowerCase();
          const label = /^[a-z0-9][a-z0-9_.:-]{0,79}$/i.test(rawLabel) ? rawLabel : el.tagName.toLowerCase();
          const href = el instanceof HTMLAnchorElement ? normalizePath(el.pathname) : undefined;
          track(OBS_EVENTS.click, { label, href, path });
          if (href && /\.(apk|exe|zip)$/i.test(el.getAttribute("href") || "")) {
            track(OBS_EVENTS.downloadClicked, { label, href, path });
          }
        }
        const now = Date.now();
        if (last && now - last.t < 700 && Math.abs(e.clientX - last.x) < 24 && Math.abs(e.clientY - last.y) < 24) {
          last.n += 1;
          last.t = now;
          if (last.n === 3) track(OBS_EVENTS.rageClick, { path });
        } else {
          last = { x: e.clientX, y: e.clientY, t: now, n: 1 };
        }
        if (!el) {
          const before = document.body.innerHTML.length;
          setTimeout(() => {
            if (Math.abs(document.body.innerHTML.length - before) < 8) {
              track(OBS_EVENTS.deadClick, { path });
            }
          }, 600);
        }
      } catch {
        /* ignore */
      }
    },
    { capture: true, passive: true },
  );
  window.addEventListener("pagehide", () => flush(true));
}

/** Boot the whole browser layer (called on idle from spaBoot). */
export function initObservability() {
  // Store UTM/click IDs from the landing URL (echoed through the signup
  // links by serveLanding) — only if consent already exists; when the
  // visitor accepts later, the parameters are still in the URL.
  captureAttribution();
  window.addEventListener(COOKIES_ACCEPTED_EVENT, () => captureAttribution());
  window.addEventListener(COOKIES_REJECTED_EVENT, () => {
    clearAttribution();
    // Withdrawal drops anything queued and the stored identifiers
    // (anon id, merge marker, once-guards keyed by user id).
    queue = [];
    distinctId = null;
    try {
      localStorage.removeItem("ceyo_anon_id");
      localStorage.removeItem("ceyo_identified_for");
      for (const k of Object.keys(localStorage)) {
        if (k.startsWith("ceyo_obs_once_")) localStorage.removeItem(k);
      }
    } catch { /* ignore */ }
  });
  initClickTracking();
  track(OBS_EVENTS.pageView, { referrer_host: safeReferrerHost() });
}

function safeReferrerHost(): string | undefined {
  try {
    return document.referrer ? new URL(document.referrer).hostname : undefined;
  } catch {
    return undefined;
  }
}
