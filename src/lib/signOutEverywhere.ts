/** @doc Single, reliable sign-out path used by every logout affordance. */
import { supabase } from "@/integrations/supabase/client";
import { safeInternalPath } from "@/lib/security/safeRedirect";
import { markTelegramSignedOut } from "@/lib/telegramAuth";

/**
 * Account-bound localStorage entries that must not survive sign-out or an
 * account switch on a shared device: cached chats/profile (contains the
 * email), the active-account snapshot, hub/bot caches, page snapshots and
 * the native-Google PKCE storage. Mirrors App's clearUserCaches list, but
 * runs here too because a stale session may never emit SIGNED_OUT (the
 * exact case this helper exists for), so App's listener never fires.
 */
const ACCOUNT_KEY_PREFIXES = [
  "megsy_cache_",
  "megsy_conv_cache_",
  "megsy_sidebar_conv_",
  "ceyo_pp_cache_v1:",
  "ceyo_my_profile",
  "megsy:active-account",
  "megsy_agent_hub",
  "ceyo_primary_bot",
  "ceyo_bot_notify:",
  "ceyo_notified_v1",
  "ceyo:page-state:v1:",
  "megsy:pagesnap:",
];
const ACCOUNT_KEYS = new Set([
  "megsy_last_user_id",
  // Preview-shell local work (drafts/threads/pins) for the signed-out account.
  "ceyoPreviewV20",
  "ceyo-native-google",
  "ceyo_anon_id",
  // A stored referral code would otherwise be attributed to the next
  // account that signs in on this device.
  "ceyo_ref",
]);

export function clearAccountLocalState(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (
        key &&
        (/^sb-.*-auth-token/.test(key) ||
          key.startsWith("supabase.auth.") ||
          key.startsWith("ceyo_obs_once_") ||
          ACCOUNT_KEYS.has(key) ||
          ACCOUNT_KEY_PREFIXES.some((prefix) => key.startsWith(prefix)))
      ) {
        keys.push(key);
      }
    }
    keys.forEach((key) => localStorage.removeItem(key));
  } catch {
    /* private mode / storage disabled */
  }
}

/**
 * Signing out has to work even when the stored session is already stale (the
 * usual cause of "the logout button does nothing"): `signOut()` rejects with
 * "Auth session missing" and the caller's navigation never runs.
 *
 * So: always clear local auth state, never let a provider error bubble, and
 * leave the app on the sign-in screen with a hard navigation so no cached
 * protected view survives.
 */
export async function signOutEverywhere(redirectTo = "/auth"): Promise<void> {
  // Inside Telegram, boot auto-login would otherwise immediately recreate
  // the session on the hard navigation below.
  markTelegramSignedOut();
  // Global first: a local sign-out clears the stored session, after which
  // there is no token left to revoke server-side.
  try {
    await supabase.auth.signOut();
  } catch {
    /* global revoke is best-effort */
  }
  try {
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    /* session already gone — keep going */
  }
  clearAccountLocalState();
  if (typeof window !== "undefined") {
    window.location.replace(safeInternalPath(redirectTo) ?? "/auth");
  }
}
