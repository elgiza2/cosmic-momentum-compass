import { featureFlagsFrom, type FeatureFlag } from "./featureFlags";

/** Read fresh on every call (no cache) so a restarted process with a flipped
 *  env value takes effect immediately; defaults stay ON (see featureFlags). */
export function featureEnabled(flag: FeatureFlag): boolean {
  try {
    return featureFlagsFrom(process.env)[flag];
  } catch {
    return true; // fail-soft: never disable a feature because env read failed
  }
}
