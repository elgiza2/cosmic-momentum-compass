import { useMemo, useState } from "react";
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

function logoSources(item: Integration): string[] {
  const out: string[] = [];
  const appSlug = (item.app || item.id || "").toLowerCase();
  if (item.logoUrl && !PLACEHOLDER_LOGO_SLUGS.has(appSlug)) out.push(item.logoUrl);
  const slug = SIMPLE_ICON_ALIASES[appSlug] || (item.pipedreamSlug || item.app || item.id)
    .toLowerCase()
    .replace(/[_\s]+/g, "")
    .replace(/[^a-z0-9-]/g, "");
  if (slug) out.push(`https://cdn.simpleicons.org/${slug}`);
  const domain = item.domain || DOMAIN_OVERRIDES[appSlug];
  if (domain) {
    out.push(`https://www.google.com/s2/favicons?domain=${domain}&sz=128`);
    out.push(`https://icons.duckduckgo.com/ip3/${domain}.ico`);
    out.push(`https://unavatar.io/${domain}?fallback=false`);
  }
  return [...new Set(out)];
}

/** Remember which source worked per app so rows don't flicker through
 *  404s on every visit (module cache + localStorage). */
const logoCache = new Map<string, string>();
try {
  const saved = JSON.parse(localStorage.getItem("ceyo-logo-cache") || "{}") as Record<string, string>;
  for (const [k, v] of Object.entries(saved)) logoCache.set(k, v);
} catch { /* private mode */ }
function rememberLogo(app: string, src: string) {
  if (logoCache.get(app) === src) return;
  logoCache.set(app, src);
  try { localStorage.setItem("ceyo-logo-cache", JSON.stringify(Object.fromEntries([...logoCache].slice(-400)))); } catch { /* full */ }
}

export function IntegrationLogo({ item, size = 40 }: { item: Integration; size?: number }) {
  const sources = useMemo(() => {
    const all = logoSources(item);
    const cached = logoCache.get(item.app);
    return cached && all.includes(cached) ? [cached, ...all.filter((s) => s !== cached)] : all;
  }, [item]);
  const [idx, setIdx] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const src = sources[idx];

  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center overflow-hidden"
      style={{ width: size, height: size, background: "#fff", borderRadius: Math.round(size * 0.28), boxShadow: "inset 0 0 0 1px rgba(0,0,0,.06)" }}
    >
      {!loaded && <span className="text-sm font-semibold" style={{ color: "#1c1c1e" }} aria-hidden="true">{item.name.slice(0, 1)}</span>}
      {src && (
        <img
          src={src}
          alt={item.name}
          loading="lazy"
          decoding="async"
          className="absolute object-contain"
          style={{ width: size * 0.78, height: size * 0.78, background: "transparent", opacity: loaded ? 1 : 0 }}
          onLoad={(e) => {
            // Tiny placeholder images "load" fine; reject them so the
            // next fallback (real brand mark) gets its chance.
            const img = e.currentTarget;
            if (img.naturalWidth > 0 && img.naturalWidth <= 16 && idx < sources.length - 1) { setIdx(idx + 1); return; }
            setLoaded(true); rememberLogo(item.app, src);
          }}
          onError={() => { setLoaded(false); setIdx((i) => i + 1); }}
        />
      )}
    </span>
  );
}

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
