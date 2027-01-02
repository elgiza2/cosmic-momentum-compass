import { marketerCodeForHost } from "@/lib/referrals/rules";
/** Which Ceyo surface this host serves. Browser-safe. Hamza's structure (Dec 12, 2026):
 *  ceyo.si = landing + SEO/search pages only, web.ceyo.si = web version,
 *  app.ceyo.si = Android app, telegram.ceyo.si = Telegram version (Mini App;
 *  Stars payments + Telegram auto-registration exist ONLY there).
 *  ceyo.app also serves the landing (301s public pages to ceyo.si).
 *  Other hosts (preview, localhost) act as the web app. */
export type Surface = "landing" | "web" | "android" | "telegram" | "api" | "startups" | "computer" | "booking" | "agentkit";

export const DOMAINS = { landing: "ceyo.si", web: "web.ceyo.si", android: "app.ceyo.si", telegram: "telegram.ceyo.si", api: "api.ceyo.si", startups: "startups.ceyo.si", computer: "computer.ceyo.si", booking: "booking.ceyo.si", agentkit: "agentkit.ceyo.si" } as const;

/** Every host that serves the public landing pages. */
export const LANDING_HOSTS = ["ceyo.si", "ceyo.app", "matra.ceyo.app"] as const;

/** Marketer landing subdomains add ?ref=<code> to every link into the web app. */
const withRef = (host: string, url: string) => {
  const code = marketerCodeForHost(host);
  return code ? `${url}${url.includes("?") ? "&" : "?"}ref=${code}` : url;
};

/** The 20 SEO topic pages: English at /<slug>, other languages at /<lang>/<slug>. */
export const SEO_PAGE_SLUGS = ["personal-ai-assistant", "ai-research-assistant", "autonomous-ai-agents-for-projects", "ai-agents-for-business", "telegram-ai-bot-team", "ai-bot-team", "ai-agents-for-freelancers", "ai-agents-for-founders", "ai-project-assistant", "ai-automation-assistant", "chatgpt-alternative-for-whole-projects", "manus-alternative-for-ongoing-projects", "openclaw-alternative", "always-on-ai-agent", "agentic-ai", "ai-digital-employee", "browser-ai-agent", "ai-agent-with-memory", "telegram-ai-assistant", "ai-agents-2027"] as const;
export const SEO_PAGE_LANGS = ["ar", "es", "fr", "de", "pt", "ru", "tr", "hi", "zh"] as const;

const PUBLIC_PATHS = /^\/(contest|terms|privacy|subscription-terms|subscriptions|refund|refund-policy|about|research|advisors|news|contact|cookies|security|delete-account|docs|pricing|compare|countries|guides|sitemap\.xml|llms\.txt|llms-full\.txt|robots\.txt|en|ar|es|fr|de|pt|ru|tr|hi|zh|personal-ai-assistant|ai-research-assistant|autonomous-ai-agents-for-projects|ai-agents-for-business|telegram-ai-bot-team|ai-bot-team|ai-agents-for-freelancers|ai-agents-for-founders|ai-project-assistant|ai-automation-assistant|chatgpt-alternative-for-whole-projects|manus-alternative-for-ongoing-projects|openclaw-alternative|always-on-ai-agent|agentic-ai|ai-digital-employee|browser-ai-agent|ai-agent-with-memory|telegram-ai-assistant|ai-agents-2027)(\/|$)/;

export const bare = (host: string) => host.toLowerCase().replace(/:\d+$/, "").replace(/^www\./, "");

/** True inside the Ceyo Android app shell (native WebView), whatever host
 *  it loads — the shell now loads the current Lovable build, whose host
 *  alone would read as the "web" surface and show web/pricing screens in
 *  the app. The shell stamps its UA and exposes the CeyoNative bridge. */
export function isAndroidShell(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as { CeyoNative?: unknown; MegsyAndroid?: unknown };
  return !!w.CeyoNative || !!w.MegsyAndroid || /CeyoAndroid\//.test(navigator.userAgent || "");
}

export function surfaceFor(host: string): Surface {
  const h = bare(host);
  if ((LANDING_HOSTS as readonly string[]).includes(h)) return "landing";
  if (h === DOMAINS.android) return "android";
  if (h === DOMAINS.telegram) return "telegram";
  if (h === DOMAINS.api) return "api";
  if (h === DOMAINS.startups) return "startups";
  if (h === DOMAINS.computer) return "computer";
  if (h === DOMAINS.booking) return "booking";
  if (h === DOMAINS.agentkit) return "agentkit";
  return "web";
}

/** True only on the Telegram version's host (telegram.ceyo.si). */
export function isTelegramSurface(host: string): boolean {
  return surfaceFor(host) === "telegram";
}

/** Gate for Telegram-only features (Stars payments, Telegram auto-registration):
 *  allowed on telegram.ceyo.si, and on non-production hosts (preview/localhost)
 *  so they can be developed/tested; never on ceyo.si, web.ceyo.si or app.ceyo.si.
 *  Bot-webhook calls have no browser host — those verify Telegram's own signature
 *  instead and must not use this gate. */
export function telegramFeaturesAllowed(host: string): boolean {
  return isTelegramSurface(host) || !isProductionHost(host);
}

/** True on a production Ceyo domain (landing, web, Android or Telegram). */
export function isProductionHost(host: string): boolean {
  const h = bare(host);
  return (LANDING_HOSTS as readonly string[]).includes(h) || h === DOMAINS.web || h === DOMAINS.android || h === DOMAINS.telegram || h === DOMAINS.api || h === DOMAINS.startups || h === DOMAINS.computer || h === DOMAINS.booking || h === DOMAINS.agentkit;
}

/** True on a phone (Android app shell, mobile browser, or a small touch
 *  screen). Dec 24, 2026: a phone BROWSER on ceyo.si sees the landing
 *  home (the old phone-to-app redirect landed signed-out visitors on
 *  signup instead of the home page); only the Android app shell still
 *  opens the app directly. */
export function isPhoneDevice(): boolean {
  if (typeof window === "undefined") return false;
  if (isAndroidShell()) return true;
  if (/Android|iPhone|iPod|Mobile/i.test(navigator.userAgent || "")) return true;
  return window.matchMedia?.("(pointer: coarse)").matches === true && window.innerWidth <= 820;
}

/** Whether "/" should show the landing page: every browser on a landing
 *  host, phone included — never bounce the mobile home to signup. The
 *  Android app shell is the one exception. Previews opt in with
 *  ?landing=1. `phone` is kept for call-site compatibility. */
export function showsLanding(host: string, search = "", phone = isPhoneDevice()): boolean {
  void phone;
  if (isAndroidShell()) return false;
  if (surfaceFor(host) === "landing") return true;
  if (isProductionHost(host)) return false;
  const q = new URLSearchParams(search);
  if (q.get("landing") === "0" || q.get("app") === "1") return false;
  if (q.get("landing") === "1") return true;
  // Preview/local root is the public landing for signed-out visitors;
  // a saved session keeps opening the app.
  try { return !Object.keys(localStorage).some((k) => k.includes("-auth-token")); } catch { return true; }
}

/** On a landing domain only "/" and public pages stay; app paths move to the web app with the same path. */
export function landingRedirect(host: string, path: string, search = "", phone = isPhoneDevice()): string | null {
  void phone; // Dec 24: the mobile home stays on the landing host.
  // api/startups are full separate sites with their own registration:
  // never send their users to ceyo.si or web.ceyo.si.
  if (surfaceFor(host) === "api") {
    if (path === "/" || path === "/developers" || path.startsWith("/v1/") || path === "/v1" || path.startsWith("/api/")) return null;
    return `https://${DOMAINS.api}/`;
  }
  // computer.ceyo.si is the dedicated Agent Computer / pairing surface
  // (Hamza, Dec 22, 2026): the pairing page at "/", sign-in, and the
  // desktop API only — everything else returns to the pairing page.
  if (surfaceFor(host) === "computer") {
    if (path === "/" || path === "/computer" || path.startsWith("/auth") || path.startsWith("/api/")) return null;
    return `https://${DOMAINS.computer}/`;
  }
  if (surfaceFor(host) === "startups") {
    if (path === "/" || path === "/startups" || path.startsWith("/api/")) return null;
    return `https://${DOMAINS.startups}/`;
  }
  if (surfaceFor(host) === "booking" || surfaceFor(host) === "agentkit") {
    return path === "/" ? null : `https://${host}/`;
  }
  if (surfaceFor(host) !== "landing") return null;
  // "/" stays home on every device (phone browsers included); only app
  // paths move to the web app.
  if (path === "/" || PUBLIC_PATHS.test(path)) return null; if (!/^\/(auth|onboarding|checkout|settings|bots|groups|channels|stories|profile|wallet|subscription|gift|referral|earn|admin|api|chat|login|signup|dashboard|app|home|explore|search|notifications|messages|create|post|user|u|bot|group|channel|live|marketplace|developers|startups|computer|booking|agentkit|telegram)(\/|$)/.test(path)) return null; // unknown path: real 404, never chat
  return withRef(host, `https://${DOMAINS.web}${path}${search}`);
}

/** Where landing buttons send people to use the app. */
export function webAppUrl(host: string, currentOrigin: string, path: string): string {
  return withRef(host, `${webAppOrigin(host, currentOrigin)}${path}`);
}

export function webAppOrigin(host: string, currentOrigin: string): string {
  // The deployment alias behind the Cloudflare proxy is production too:
  // CTAs rendered there must point at web.ceyo.si, never ceyo.vercel.app.
  return isProductionHost(host) || bare(host) === "ceyo.vercel.app" ? `https://${DOMAINS.web}` : currentOrigin;
}

/** The one address search engines should index. Every production host points its canonical links here,
 *  so ceyo.si, ceyo.app, marketer subdomains and web.ceyo.si never compete as duplicate copies. */
export const SEO_HOST = "ceyo.si";

/** Origin for canonical/hreflang/sitemap links: always the SEO host, so the
 *  same page on web.ceyo.si, a Lovable/Vercel preview or any other duplicate
 *  host canonicalises to ceyo.si instead of competing with it. Only local
 *  development keeps its own origin (so dev links stay clickable). */
export function canonicalOrigin(host: string, requestOrigin: string): string {
  const h = bare(host);
  return h === "localhost" || h === "127.0.0.1" || h === "[::1]" ? requestOrigin : `https://${SEO_HOST}`;
}

/** True for paths that belong to the public website (crawlable on every host). */
export function isPublicPath(path: string): boolean {
  return path === "/" || PUBLIC_PATHS.test(path);
}

/** Canonical Vercel production alias. The Cloudflare Worker proxy in front of
 *  ceyo.si/web/app/telegram forwards to this host, so the origin server sees
 *  it instead of the visitor's domain (Dec 23, 2026: every public page was
 *  served "x-robots-tag: noindex, nofollow" because this host read as an
 *  unknown preview duplicate). */
export const DEPLOYMENT_HOSTS = ["ceyo.vercel.app"] as const;

/** X-Robots-Tag for a page. SEO lives on ceyo.si only: the Android shell, the
 *  Telegram version and the computer surface are never indexed, and neither
 *  is any duplicate copy of the site — every page on web.ceyo.si (public
 *  pages included; their canonical already points at ceyo.si) and every
 *  Lovable/Vercel/unknown preview host is noindex, so duplicates never
 *  compete with the canonical host. Landing hosts and localhost stay
 *  indexable; api/startups are separate surfaces and keep their own rules.
 *  Behind the Cloudflare proxy the origin only sees the deployment alias and
 *  cannot tell ceyo.si from web/app/telegram, so there the path decides:
 *  public pages stay indexable (their canonical points at ceyo.si) and every
 *  private/app screen stays noindex. Once the domains are verified on Vercel
 *  and served directly, the per-host rules above apply again on their own. */
export function robotsTagFor(host: string, path: string): string | null {
  const h = bare(host);
  if (h === "localhost" || h === "127.0.0.1" || h === "[::1]") return null;
  if ((DEPLOYMENT_HOSTS as readonly string[]).includes(h)) {
    return isPublicPath(path) ? null : "noindex, nofollow";
  }
  const surface = surfaceFor(host);
  if (surface === "landing" || surface === "api" || surface === "startups") return null;
  if (surface === "web" && isProductionHost(host)) return "noindex";
  return "noindex, nofollow";
}

/** Host and origin of a request. x-forwarded-host is trusted only when it
 *  names one of our own production hosts (the Cloudflare Worker proxy sets it
 *  to the visitor's ceyo.si/web/app/telegram domain) or behind the local dev
 *  proxy; an arbitrary forwarded host is ignored, so nobody can spoof a
 *  surface or origin we do not own. The worker additionally stamps
 *  x-ceyo-host: Vercel overwrites x-forwarded-host with its own deployment
 *  host before the function runs (verified live 2 Jan 2027), so behind the
 *  proxy the forwarded chain arrives as the deployment alias and the
 *  landing surface was lost ("/" served the JS shell with no static H1).
 *  x-ceyo-host passes through untouched; it is trusted only when it names
 *  one of our production hosts AND the request host itself is not already
 *  a production host, so a direct hit on ceyo.si/web.ceyo.si keeps its own
 *  host and the header cannot spoof a surface there. */
export function requestHostOrigin(request: Request): { url: URL; host: string; origin: string } {
  const url = new URL(request.url);
  const workerHost = (request.headers.get("x-ceyo-host") ?? "").split(",")[0]?.trim() ?? "";
  if (workerHost && isProductionHost(workerHost) && !isProductionHost(url.hostname)) {
    const host = bare(workerHost);
    return { url, host, origin: `https://${host}` };
  }
  const forwarded = (request.headers.get("x-forwarded-host") ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  // Behind the Cloudflare -> Vercel proxy chain the first entry can be an
  // internal deployment alias (ceyo.vercel.app), which is not a trusted
  // production host; scan for the first entry that is one of ours.
  const fwd = forwarded.find((h) => url.hostname === "localhost" || isProductionHost(h)) ?? null;
  return { url, host: fwd || url.host, origin: fwd ? `https://${fwd}` : url.origin };
}
