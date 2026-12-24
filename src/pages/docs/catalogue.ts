export const DOC_CATALOGUE = [
  { slug: "quick-start", label: "Quick Start" },
  { slug: "authentication", label: "Authentication" },
  { slug: "endpoints", label: "Endpoints" },
  { slug: "rate-limits", label: "Rate Limits" },
  { slug: "errors", label: "Errors" },
  { slug: "webhooks", label: "Webhooks" },
  { slug: "sdks", label: "SDKs" },
  { slug: "api-versions", label: "API Versions" },
  { slug: "support", label: "Support" },
] as const;

export type DocEntry = { slug: string; label: string; title: string; description: string; source: string }; export const DOCS: DocEntry[] = DOC_CATALOGUE.map((doc) => ({ ...doc, title: doc.label + " — Ceyo Docs", description: doc.label + " documentation for Ceyo.", source: "# " + doc.label + "\n\n" + doc.label + " documentation for Ceyo." })); export function docPath(slug: string) { return slug === "overview" ? "/docs" : "/docs/" + slug; } export function findDoc(slug: string | undefined) { return DOCS.find((doc) => doc.slug === (slug ?? "overview")); }
