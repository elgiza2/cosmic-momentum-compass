/** Single source of truth for mapping Ceyo catalogue app ids to Composio
 *  toolkit slugs. Shared by the server (composio.server) and the browser
 *  (integrationBackend) so connected-account matching can never drift from
 *  the slug used to create the connection. Pure module: safe on both sides. */
const aliases: Record<string, string> = {
  google_sheets: "googlesheets",
  google_docs: "googledocs",
  google_calendar: "googlecalendar",
  google_drive: "googledrive",
  google_forms: "googleforms",
  microsoft_outlook: "outlook",
  outlook: "outlook",
  airtable_oauth: "airtable",
  shopify_developer_app: "shopify",
  youtube_data_api: "youtube",
  facebook_pages: "facebook",
  instagram_business: "instagram",
};

export const toolkitSlug = (app: string) =>
  aliases[app.trim().toLowerCase()] || app.replace(/[^a-z0-9]/gi, "").toLowerCase();
