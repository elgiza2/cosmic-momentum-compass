/** Guest entry gate: Welcome comes before signup, exactly once per browser.
 *
 * Landing (ceyo.si) and the app (web.ceyo.si) are different origins, so the
 * landing cannot read the app's "seen welcome" flag. Start CTAs therefore go
 * to /welcome on the app host, which decides here: first-visit guests see the
 * tour and Get Started continues to signup; returning guests who finished
 * Welcome go straight to signup; signed-in users go home untouched.
 */

import { parseAttributionParams } from "@/lib/analytics/attribution";

export const WELCOME_SEEN_KEY = "ceyo.welcome.v1";
export const WELCOME_SEEN_LEGACY_KEY = "megsy_seen_welcome_v2";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

const defaultStorage = (): StorageLike | null => {
  try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; }
};

export function hasSeenWelcome(storage: StorageLike | null = defaultStorage()): boolean {
  try {
    return !!(storage?.getItem(WELCOME_SEEN_KEY) || storage?.getItem(WELCOME_SEEN_LEGACY_KEY));
  } catch { return false; }
}

export function markWelcomeSeen(storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.setItem(WELCOME_SEEN_KEY, "1");
    storage?.setItem(WELCOME_SEEN_LEGACY_KEY, "1");
  } catch { /* private mode: tour may repeat, entry still works */ }
}

const PLANS = new Set(["plus", "pro", "ultra"]);
const INTERVALS = new Set(["monthly", "yearly"]);

/** Plans page for a chosen paid tier — the plan must survive signup. */
export function plansPathFromSearch(search: string | URLSearchParams): string | null {
  const q = typeof search === "string" ? new URLSearchParams(search) : search;
  const plan = q.get("plan");
  if (!plan || !PLANS.has(plan)) return null;
  const out = new URLSearchParams({ plan });
  const interval = q.get("interval");
  if (interval && INTERVALS.has(interval)) out.set("interval", interval);
  return `/settings/plans?${out.toString()}`;
}

/** Only allowlisted signup params survive the Welcome hop (plan/interval/ref). */
export function signupPathFromSearch(search: string | URLSearchParams): string {
  const q = typeof search === "string" ? new URLSearchParams(search) : search;
  const out = new URLSearchParams({ mode: "signup" });
  const plan = q.get("plan");
  if (plan && PLANS.has(plan)) out.set("plan", plan);
  const interval = q.get("interval");
  if (interval && INTERVALS.has(interval)) out.set("interval", interval);
  const ref = q.get("ref");
  if (ref && /^[a-z0-9_-]{1,32}$/i.test(ref)) out.set("ref", ref);
  // Campaign attribution survives the Welcome hop too (UTM/fbclid/…),
  // sanitized allowlist only — Start → /welcome → signup must not drop it.
  for (const [k, v] of Object.entries(parseAttributionParams(q))) if (v) out.set(k, v);
  // Land on the chosen plan after auth instead of dropping it at signup.
  const plans = plansPathFromSearch(q);
  if (plans) out.set("redirect", plans);
  else {
    // A guest deep link (/settings/plans?order=…, /library, /g/<user>)
    // arrives here as ?redirect=… from ProtectedRoute; keep it through
    // Welcome → signup. Same-origin relative paths only, never back to
    // an auth/welcome path (that would loop). AuthPage re-validates it.
    const redirect = q.get("redirect");
    if (
      redirect && redirect.startsWith("/") && !redirect.startsWith("//") &&
      !/^\/(auth|login|signin|signup|register|welcome)(\?|#|\/|$)/.test(redirect)
    ) out.set("redirect", redirect);
  }
  return `/auth?${out.toString()}`;
}

/** Where /welcome sends someone who should not see the tour, or null to show it. */
export function welcomeRedirect(opts: {
  signedIn: boolean;
  seen: boolean;
  search: string | URLSearchParams;
}): string | null {
  if (opts.signedIn) return plansPathFromSearch(opts.search) ?? "/";
  if (opts.seen) return signupPathFromSearch(opts.search);
  return null;
}
