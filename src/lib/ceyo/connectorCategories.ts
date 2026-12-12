import type { Integration } from "@/lib/integrationsData";
import { toolkitSlug } from "./toolkitSlug";

/** Connector directory sections. Composio toolkit categories are raw tags
 *  ("developer tools", "email", "crm"…); each maps into one clean section.
 *  First matching section wins, so order matters: specific sections come
 *  before broad ones (Social before Marketing, Finance before Business). */
export interface ConnectorSection {
  slug: string;
  name: string;
  /** Composio category tags (lowercase) that belong to this section. */
  tags: string[];
}

export const CONNECTOR_SECTIONS: ConnectorSection[] = [
  {
    slug: "productivity",
    name: "Productivity",
    tags: ["productivity", "email", "calendar", "scheduling & booking", "documents", "notes", "task management", "project management", "file management & storage", "storage", "spreadsheets", "forms & surveys", "signatures", "time tracking software", "bookmark managers", "transcription", "ai meeting assistants", "video conferencing", "team collaboration", "team chat", "communication", "phone & sms", "notifications", "transactional email"],
  },
  {
    slug: "social",
    name: "Social",
    tags: ["social media accounts", "social", "social & creator data"],
  },
  {
    slug: "media",
    name: "Media",
    tags: ["video & audio", "images & design", "design", "audio & speech", "media generation", "video generation", "ai content generation", "content & files", "lifestyle & entertainment", "news & lifestyle", "gaming"],
  },
  {
    slug: "developer",
    name: "Developer",
    tags: ["developer tools", "model context protocol", "databases", "server monitoring", "it operations", "security & identity tools", "website builders", "website & app building", "app builder", "ai web scraping", "web scraping & browser", "url shortener", "internet of things"],
  },
  {
    slug: "ai",
    name: "AI",
    tags: ["artificial intelligence", "ai agents", "ai models", "ai chatbots", "ai assistants", "ai document extraction", "ai safety compliance detection", "web search & research"],
  },
  {
    slug: "marketing",
    name: "Marketing",
    tags: ["marketing automation", "marketing", "social media marketing", "email newsletters", "ads & conversion", "seo & ai visibility", "reviews", "customer appreciation", "webinars"],
  },
  {
    slug: "finance",
    name: "Finance",
    tags: ["accounting", "payment processing", "payments", "market data", "taxes", "proposal & invoice management", "fundraising", "finance"],
  },
  {
    slug: "health",
    name: "Health",
    tags: ["health", "fitness", "wellness"],
  },
  {
    slug: "business",
    name: "Business",
    tags: ["crm", "sales & crm", "ai sales tools", "analytics", "business intelligence", "dashboards", "customer support", "support", "ecommerce", "commerce", "human resources", "hr talent & recruitment", "contact management", "people & contact data", "company data", "education", "online courses", "legal & public records", "call tracking", "places & weather", "documents & ocr", "product management", "business", "automation", "deployment", "apps"],
  },
];

const TAG_TO_SECTION = new Map<string, ConnectorSection>();
for (const section of CONNECTOR_SECTIONS)
  for (const tag of section.tags) if (!TAG_TO_SECTION.has(tag)) TAG_TO_SECTION.set(tag, section);

export const sectionBySlug = (slug: string) => CONNECTOR_SECTIONS.find((s) => s.slug === slug);

/** Section for one app: Composio tags first (source of truth), then the
 *  static catalogue category, then Business so nothing is lost. */
const sectionCache = new WeakMap<Integration, ConnectorSection>();
export function sectionOf(item: Integration): ConnectorSection {
  const cached = sectionCache.get(item);
  if (cached) return cached;
  const tags = new Set((item.categories || []).map((t) => t.trim().toLowerCase()));
  let found: ConnectorSection | undefined;
  for (const section of CONNECTOR_SECTIONS)
    if (section.tags.some((tag) => tags.has(tag))) { found = section; break; }
  found = found || TAG_TO_SECTION.get((item.category || "").trim().toLowerCase()) || CONNECTOR_SECTIONS[CONNECTOR_SECTIONS.length - 1];
  sectionCache.set(item, found);
  return found;
}

/** Well-known apps first, in roughly the order people look for them. */
export const POPULAR_SLUGS = [
  "gmail", "googlecalendar", "googledrive", "googlesheets", "googledocs", "outlook", "slack", "notion",
  "microsoft_teams", "zoom", "dropbox", "github", "gitlab", "linear", "jira", "trello", "asana",
  "airtable", "figma", "canva", "instagram", "facebook", "twitter", "linkedin", "youtube", "whatsapp",
  "telegram", "discord", "spotify", "salesforce", "hubspot", "stripe", "shopify", "wordpress",
  "mailchimp", "google_analytics", "supabase", "vercel", "netlify", "openai", "anthropic", "perplexityai",
  "reddit", "twitch", "tiktok", "pinterest", "snapchat", "threads", "calendly", "typeform", "zapier",
  "make", "monday", "clickup", "todoist", "evernote", "miro", "webflow", "wix", "squarespace",
  "quickbooks", "xero", "paypal", "square", "zendesk", "intercom", "freshdesk", "pipedrive", "zoho",
  "google_ads", "meta_ads", "amazon", "ebay", "etsy", "twilio", "sendgrid", "resend", "firebase",
  "mongodb", "postgres", "mysql", "redis", "docker", "kubernetes", "aws", "google_cloud", "azure",
];
const POPULAR_RANK = new Map(POPULAR_SLUGS.map((slug, i) => [slug, i]));

/** Featured row on the directory home (repeats inside its section, like
 *  other connector directories). */
export const FEATURED_SLUGS = ["gmail", "slack", "notion"];

/** Connected first, then well-known apps, then A–Z. */
export function sortConnectors(items: Integration[], isConnected: (item: Integration) => boolean): Integration[] {
  return [...items].sort((a, b) => {
    const byConnected = Number(isConnected(b)) - Number(isConnected(a));
    if (byConnected) return byConnected;
    const ra = POPULAR_RANK.get(toolkitSlug(a.app)) ?? Number.MAX_SAFE_INTEGER;
    const rb = POPULAR_RANK.get(toolkitSlug(b.app)) ?? Number.MAX_SAFE_INTEGER;
    if (ra !== rb) return ra - rb;
    return a.name.localeCompare(b.name);
  });
}
