/**
 * Phase 7 kill switches for the riskiest new features.
 *
 * Server-only env flags, ALL default ON: a missing/blank/unknown value keeps
 * the feature enabled (fail-soft — a typo in an unrelated variable must never
 * silently disable voice or background work). Only an explicit off value
 * ("0", "false", "off", "no", case-insensitive) disables a feature, so an
 * operator can stop one subsystem during an incident without a code change.
 * Values are read on the server only and never sent to the browser.
 */
export type FeatureFlag = "voice" | "background_tasks" | "team_delegation" | "memory_extract" | "cards";

export const FEATURE_FLAG_ENV: Record<FeatureFlag, string> = {
  voice: "CEYO_FLAG_VOICE",
  background_tasks: "CEYO_FLAG_BACKGROUND_TASKS",
  team_delegation: "CEYO_FLAG_TEAM_DELEGATION",
  memory_extract: "CEYO_FLAG_MEMORY_EXTRACT",
  cards: "CEYO_FLAG_CARDS",
};

const OFF = new Set(["0", "false", "off", "no", "disabled"]);

export function parseFeatureFlag(raw: string | undefined | null): boolean {
  if (raw == null) return true;
  const value = raw.trim().toLowerCase();
  if (!value) return true;
  return !OFF.has(value);
}

export function featureFlagsFrom(env: Record<string, string | undefined>): Record<FeatureFlag, boolean> {
  return {
    voice: parseFeatureFlag(env[FEATURE_FLAG_ENV.voice]),
    background_tasks: parseFeatureFlag(env[FEATURE_FLAG_ENV.background_tasks]),
    team_delegation: parseFeatureFlag(env[FEATURE_FLAG_ENV.team_delegation]),
    memory_extract: parseFeatureFlag(env[FEATURE_FLAG_ENV.memory_extract]),
    cards: parseFeatureFlag(env[FEATURE_FLAG_ENV.cards]),
  };
}
