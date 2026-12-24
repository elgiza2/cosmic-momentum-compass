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

export function findDoc(slug: string) {
  return DOC_CATALOGUE.find((doc) => doc.slug === slug);
}

export const DOCS = DOC_CATALOGUE.map((doc) => ({ ...doc, title: doc.label, description: doc.label + ' documentation for Ceyo.', body: '', content: '', sections: [] as string[] }));
