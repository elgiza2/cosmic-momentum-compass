export const REQUIRED_SERVER_SETTINGS = [
  "SUPABASE_URL",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "TELEGRAM_ADMIN_IDS",
] as const;

// Lovable reserves SUPABASE_* secret names; CEYO_* aliases count as present.
const SETTING_ALIASES: Partial<Record<(typeof REQUIRED_SERVER_SETTINGS)[number], string>> = {
  SUPABASE_URL: "CEYO_SUPABASE_URL",
  SUPABASE_SERVICE_ROLE_KEY: "CEYO_SERVICE_ROLE_KEY",
};

// Optional startup-program integrations. Env presence only: keys stored
// in the Supabase pool do not show here (this check reads process.env by
// design), so a false here means "not in env", never "not configured".
export const OPTIONAL_INTEGRATION_SETTINGS = [
  "KEIKI_WEBHOOK_SECRET",
  "KEIKI_API_KEY",
  "SVIX_API_KEY",
  "HATCHET_CLIENT_TOKEN",
  "MONGODB_URI",
  "VOYAGE_API_KEY",
] as const;

/** Reports presence only, never a setting's value. */
export function configStatus(env: Record<string, string | undefined>) {
  const settings = Object.fromEntries(
    REQUIRED_SERVER_SETTINGS.map((name) => [
      name,
      Boolean(env[name]?.trim() || (SETTING_ALIASES[name] && env[SETTING_ALIASES[name]]?.trim())),
    ]),
  ) as Record<(typeof REQUIRED_SERVER_SETTINGS)[number], boolean>;
  const integrations = Object.fromEntries(
    OPTIONAL_INTEGRATION_SETTINGS.map((name) => [name, Boolean(env[name]?.trim())]),
  ) as Record<(typeof OPTIONAL_INTEGRATION_SETTINGS)[number], boolean>;
  return { ready: Object.values(settings).every(Boolean), settings, integrations };
}
