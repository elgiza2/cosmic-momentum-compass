import { memo, useEffect, useMemo, useState } from "react";
import { Check, ChevronRight, Loader2 } from "lucide-react";
import type { Integration } from "@/lib/integrationsData";

/** Ordered logo sources. The service's own domain is tried first because it
 *  always resolves; Simple Icons only has a subset of brands and every miss
 *  costs a visible 404 + logo flicker. */
/** Toolkits whose Composio logo is a tiny/placeholder/broken image (verified
 *  live Dec 11, 2026, ~/workspace/composio-verify/summary.md): skip it so the
 *  Simple Icons / favicon fallbacks win instead of a placeholder that loads. */
const PLACEHOLDER_LOGO_SLUGS = new Set([
  "fraudlabs_pro", "test_app", "humanitix", "stripe", "productboard", "addresszen", "aha", "ambee",
  "drop_to_cdn", "ebay", "etincel_mcp", "filetopdf", "genderize", "genter", "get_transcribe",
  "glide_mcp", "goodapi_plant_trees", "ignav_flights", "ignav_flights_mcp", "moonclerk", "open_table",
  "outbound_dev", "ploid", "productboard_mcp", "productnow_mcp", "recraft_mcp", "shorten_rest",
  "spider", "spider_mcp", "stripe_mcp", "supermemory", "tiingo", "vibe_prospecting_mcp",
]);

/** Simple Icons slug differs from the toolkit slug for these brands. */
const SIMPLE_ICON_ALIASES: Record<string, string> = {
  googlecalendar: "googlecalendar", googledrive: "googledrive", googlesheets: "googlesheets",
  googledocs: "googledocs", microsoft_teams: "microsoftteams", outlook: "microsoftoutlook",
  twitter: "x", monday: "mondaydotcom", google_analytics: "googleanalytics", google_ads: "googleads",
  meta_ads: "meta", open_table: "opentable", aws: "amazonwebservices", google_cloud: "googlecloud",
  postgres: "postgresql", perplexityai: "perplexity", make: "make", zoho: "zoho",
};
/** Real domains for favicon fallback when the catalogue has none. */
const DOMAIN_OVERRIDES: Record<string, string> = {
  gmail: "gmail.com", googlecalendar: "calendar.google.com", googledrive: "drive.google.com",
  googlesheets: "sheets.google.com", googledocs: "docs.google.com", outlook: "outlook.com",
  slack: "slack.com", notion: "notion.so", microsoft_teams: "teams.microsoft.com", zoom: "zoom.us",
  dropbox: "dropbox.com", github: "github.com", gitlab: "gitlab.com", linear: "linear.app",
  jira: "atlassian.com", trello: "trello.com", asana: "asana.com", airtable: "airtable.com",
  figma: "figma.com", canva: "canva.com", instagram: "instagram.com", facebook: "facebook.com",
  twitter: "x.com", linkedin: "linkedin.com", youtube: "youtube.com", whatsapp: "whatsapp.com",
  telegram: "telegram.org", discord: "discord.com", spotify: "spotify.com", salesforce: "salesforce.com",
  hubspot: "hubspot.com", stripe: "stripe.com", shopify: "shopify.com", wordpress: "wordpress.com",
  mailchimp: "mailchimp.com", supabase: "supabase.com", vercel: "vercel.com", openai: "openai.com",
  reddit: "reddit.com", twitch: "twitch.tv", tiktok: "tiktok.com", calendly: "calendly.com",
  zapier: "zapier.com", todoist: "todoist.com", zendesk: "zendesk.com", intercom: "intercom.com",
  twilio: "twilio.com", sendgrid: "sendgrid.com", firebase: "firebase.google.com", ebay: "ebay.com",
  productboard: "productboard.com", aha: "aha.io", tiingo: "tiingo.com", supermemory: "supermemory.ai",
  humanitix: "humanitix.com", open_table: "opentable.com",
};

/** Brands whose app icon carries its own filled background (Facebook blue,
 *  Instagram gradient, Spotify black…). These must fill the whole tile
 *  edge-to-edge — no white tile, no frame, no padding (owner Dec 12 02:29).
 *  Unknown apps are detected at runtime by corner-sampling the loaded logo
 *  (see probeFullBleed) and cached. */
const FULL_BLEED_SLUGS = new Set([
  "facebook", "instagram", "spotify", "whatsapp", "telegram", "discord", "youtube", "tiktok",
  "snapchat", "pinterest", "twitter", "reddit", "twitch", "threads", "messenger", "linkedin",
  "google_maps", "google_photos", "google_play", "chrome", "firefox", "opera", "brave", "edge",
  "netflix", "hulu", "disney_plus", "apple_music", "soundcloud", "vimeo", "dailymotion",
  "microsoft_teams", "skype", "viber", "signal", "line", "wechat", "kakao", "vk",
  "eight_sleep", "withings", "fitbit", "strava", "myfitnesspal", "headspace", "calm",
  "uber", "lyft", "airbnb", "booking_com", "expedia", "doordash", "ubereats", "deliveroo",
  "amazon", "ebay", "etsy", "walmart", "target", "best_buy", "ikea", "nike", "adidas",
  "paypal", "venmo", "cash_app", "coinbase", "binance", "robinhood", "revolut", "wise",
  "dropbox", "box", "evernote", "todoist", "trello", "asana", "monday", "clickup", "miro",
  "figma", "canva", "adobe", "photoshop", "illustrator", "premiere_pro", "after_effects",
  "github", "gitlab", "docker", "kubernetes", "aws", "azure", "google_cloud", "firebase",
  "openai", "anthropic", "perplexityai", "hugging_face", "replicate", "elevenlabs",
  "salesforce", "hubspot", "zendesk", "intercom", "freshdesk", "pipedrive", "zoho",
  "shopify", "wordpress", "webflow", "wix", "squarespace", "mailchimp", "sendgrid", "twilio",
  "zoom", "calendly", "typeform", "zapier", "make", "airtable", "linear", "jira", "confluence",
  "notion", "slack", "outlook", "microsoft_outlook", "onedrive", "sharepoint",
  "open_table", "opentable", "yelp", "tripadvisor", "duolingo", "quizlet", "coursera", "udemy",
  "steam", "epic_games", "playstation", "xbox", "nintendo", "roblox", "minecraft",
  "meta_ads", "google_ads", "google_analytics", "tiktok_ads", "snapchat_ads",
]);
const appSlugOf = (item: Integration) => (item.app || item.id || "").toLowerCase();
export const isFullBleedBrand = (item: Integration) => FULL_BLEED_SLUGS.has(appSlugOf(item));
/** Favicon services return the square app icon itself — always full-bleed. */
const isFaviconSource = (src: string) => /google\.com\/s2\/favicons|duckduckgo\.com\/ip3|unavatar\.io/.test(src);

function logoSources(item: Integration): string[] {
  const appSlug = appSlugOf(item);
  const composio = item.logoUrl && !PLACEHOLDER_LOGO_SLUGS.has(appSlug) ? item.logoUrl : "";
  const slug = SIMPLE_ICON_ALIASES[appSlug] || (item.pipedreamSlug || item.app || item.id)
    .toLowerCase()
    .replace(/[_\s]+/g, "")
    .replace(/[^a-z0-9-]/g, "");
  const simple = slug ? `https://cdn.simpleicons.org/${slug}` : "";
  const domain = item.domain || DOMAIN_OVERRIDES[appSlug];
  const favicons = domain ? [
    `https://www.google.com/s2/favicons?domain=${domain}&sz=128`,
    `https://icons.duckduckgo.com/ip3/${domain}.ico`,
    `https://unavatar.io/${domain}?fallback=false`,
  ] : [];
  // One preferred source first; fallbacks fire only on error (no parallel
  // probes). Full-bleed brands prefer the square app icon (favicon) so the
  // tile is covered edge-to-edge; glyph brands prefer the catalogue logo.
  const ordered = isFullBleedBrand(item)
    ? [...favicons, composio, simple]
    : [composio, simple, ...favicons];
  return [...new Set(ordered.filter(Boolean))];
}

/** Remember which source worked per app so rows don't flicker through
 *  404s on every visit (module cache + localStorage). Writes are batched:
 *  one localStorage write per burst, not one per icon (scroll lag). */
const logoCache = new Map<string, string>();
const bleedCache = new Map<string, boolean>();
try {
  const saved = JSON.parse(localStorage.getItem("ceyo-logo-cache") || "{}") as Record<string, string>;
  for (const [k, v] of Object.entries(saved)) logoCache.set(k, v);
  const bleed = JSON.parse(localStorage.getItem("ceyo-logo-bleed") || "{}") as Record<string, boolean>;
  for (const [k, v] of Object.entries(bleed)) bleedCache.set(k, v);
} catch { /* private mode */ }
let persistTimer: ReturnType<typeof setTimeout> | null = null;
function persistLogoCaches() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      localStorage.setItem("ceyo-logo-cache", JSON.stringify(Object.fromEntries([...logoCache].slice(-400))));
      localStorage.setItem("ceyo-logo-bleed", JSON.stringify(Object.fromEntries([...bleedCache].slice(-400))));
    } catch { /* full */ }
  }, 800);
}
function rememberLogo(app: string, src: string) {
  if (logoCache.get(app) === src) return;
  logoCache.set(app, src);
  persistLogoCaches();
}

/** Corner-sample a loaded logo (idle, one at a time) to learn whether it
 *  has its own filled background. Opaque, uniform, non-white corners =
 *  full-bleed. CORS-tainted images simply stay padded. */
const probeQueue: { app: string; src: string; done: (bleed: boolean) => void }[] = [];
let probing = false;
function runProbeQueue() {
  if (probing) return;
  const job = probeQueue.shift();
  if (!job) return;
  probing = true;
  const finish = (bleed: boolean | null) => {
    probing = false;
    if (bleed !== null) { bleedCache.set(job.app, bleed); persistLogoCaches(); job.done(bleed); }
    const next = () => runProbeQueue();
    if ("requestIdleCallback" in window) (window as any).requestIdleCallback(next, { timeout: 500 });
    else setTimeout(next, 30);
  };
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    try {
      const c = document.createElement("canvas");
      c.width = c.height = 24;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      if (!ctx) return finish(null);
      ctx.drawImage(img, 0, 0, 24, 24);
      const pts = [[2, 2], [21, 2], [2, 21], [21, 21]].map(([x, y]) => ctx.getImageData(x, y, 1, 1).data);
      if (pts.some((d) => d[3] < 200)) return finish(false);
      const avg = [0, 1, 2].map((i) => pts.reduce((a, d) => a + d[i], 0) / 4);
      const uniform = pts.every((d) => Math.abs(d[0] - avg[0]) < 42 && Math.abs(d[1] - avg[1]) < 42 && Math.abs(d[2] - avg[2]) < 42);
      const nearWhite = avg.every((v) => v > 238);
      finish(uniform && !nearWhite);
    } catch { finish(null); }
  };
  img.onerror = () => finish(null);
  img.src = job.src;
}
function probeFullBleed(app: string, src: string, done: (bleed: boolean) => void) {
  if (bleedCache.has(app) || probeQueue.some((j) => j.app === app)) return;
  probeQueue.push({ app, src, done });
  runProbeQueue();
}

export const IntegrationLogo = memo(function IntegrationLogo({ item, size = 40 }: { item: Integration; size?: number }) {
  const sources = useMemo(() => {
    const all = logoSources(item);
    const cached = logoCache.get(item.app);
    return cached && all.includes(cached) ? [cached, ...all.filter((s) => s !== cached)] : all;
  }, [item]);
  const [idx, setIdx] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [probedBleed, setProbedBleed] = useState<boolean | undefined>(() => bleedCache.get(item.app));
  const src = sources[idx];
  const bleed = !!src && (isFullBleedBrand(item) || isFaviconSource(src) || probedBleed === true);
  useEffect(() => { setIdx(0); setLoaded(false); }, [item.app]);

  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center overflow-hidden"
      data-full-bleed={bleed || undefined}
      style={{
        width: size, height: size,
        background: bleed ? "transparent" : "#fff",
        borderRadius: Math.round(size * 0.28),
        boxShadow: bleed ? "none" : "inset 0 0 0 1px rgba(0,0,0,.06)",
      }}
    >
      {!loaded && <span className="text-sm font-semibold" style={{ color: bleed ? "#a8a49c" : "#1c1c1e" }} aria-hidden="true">{item.name.slice(0, 1)}</span>}
      {src && (
        <img
          src={src}
          alt={item.name}
          loading="lazy"
          decoding="async"
          fetchPriority="low"
          className="absolute"
          style={bleed
            ? { inset: 0, width: "100%", height: "100%", objectFit: "cover", background: "transparent", opacity: loaded ? 1 : 0 }
            : { width: size * 0.78, height: size * 0.78, objectFit: "contain", background: "transparent", opacity: loaded ? 1 : 0 }}
          onLoad={(e) => {
            // Tiny placeholder images "load" fine; reject them so the
            // next fallback (real brand mark) gets its chance.
            const img = e.currentTarget;
            if (img.naturalWidth > 0 && img.naturalWidth <= 16 && idx < sources.length - 1) { setIdx(idx + 1); return; }
            setLoaded(true); rememberLogo(item.app, src);
            if (!bleed && probedBleed === undefined) probeFullBleed(item.app, src, setProbedBleed);
          }}
          onError={() => { setLoaded(false); setIdx((i) => i + 1); }}
        />
      )}
    </span>
  );
});

interface RowProps {
  item: Integration;
  connected: boolean;
  busy: boolean;
  onOpen: () => void;
}

/** Flat connector row — no card, sits directly on the sheet surface. */
export default function IntegrationRow({ item, connected, busy, onOpen }: RowProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      data-integration-row
      className="group flex w-full items-center gap-3 rounded-[14px] border border-transparent px-2.5 py-2.5 text-start transition-[background-color,border-color,transform] duration-150 hover:border-foreground/[0.06] hover:bg-foreground/[0.045] active:scale-[0.99] active:bg-foreground/[0.07]"
      style={{ minHeight: 60 }}
      aria-label={item.name}
    >
      <IntegrationLogo item={item} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14.5px] font-semibold text-foreground">
          {item.name}
        </span>
        <span className="mt-0.5 block truncate text-[11.5px] leading-[1.5] text-foreground/65">
          {item.description}
        </span>
      </span>
      <span className="shrink-0 text-foreground/65">
        {busy ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : connected ? (
          <Check style={{ width: 18, height: 18 }} className="text-primary" />
        ) : (
          <ChevronRight className="h-[18px] w-[18px] opacity-50 transition-transform group-hover:translate-x-0.5 rtl:rotate-180" />
        )}
      </span>
    </button>
  );
}
