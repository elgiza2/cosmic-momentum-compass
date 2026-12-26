import { parsePreviewSettings, usageAlertThreshold, DEFAULT_PREVIEW_SETTINGS, type PreviewSettings } from "./previewSettings";

/** Server loader for user_settings.notifications.preview (written by the
 * preview shell). 15s in-process cache: settings are read on hot paths
 * (agent loop start, approval gate, telemetry) and a toggle taking up to
 * 15s to bite server-side is acceptable; the shell UI updates instantly.
 * Fail-soft: a read error returns defaults for permissions/skills (the
 * approval card still protects consequential actions) but
 * sharingAllowed() fails CLOSED so an opt-out is never leaked by a hiccup. */
const cache = new Map<string, { at: number; value: PreviewSettings; ok: boolean }>();
const TTL_MS = 15_000;
export async function loadPreviewSettings(userId: string): Promise<PreviewSettings> {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin as any)
      .from("user_settings").select("notifications").eq("user_id", userId).maybeSingle();
    if (error) throw error;
    const value = parsePreviewSettings(data?.notifications);
    cache.set(userId, { at: Date.now(), value, ok: true });
    return value;
  } catch {
    cache.set(userId, { at: Date.now(), value: DEFAULT_PREVIEW_SETTINGS, ok: false });
    return DEFAULT_PREVIEW_SETTINGS;
  }
}
export async function sharingAllowed(userId?: string | null): Promise<boolean> {
  if (!userId) return true; // anonymous/server events carry no user data
  const hit = cache.get(userId);
  const value = await loadPreviewSettings(userId);
  if (hit && !hit.ok) return false;
  return value.dataSharing;
}

/** Usage alerts: called after tokens are recorded. When today's usage
 * crosses 80%/95% and the owner left usageAlerts on, stash a pending
 * alert in the same preview blob; BackgroundJobNotifier (client) shows
 * it as a system notification and clears it. There is NO web-push
 * subscription / VAPID / native token registry in the codebase, so a
 * fully-closed app cannot be alerted — this is the honest ceiling.
 * Deduped per user+day+threshold in-process AND by the pending marker. */
const alerted = new Set<string>();
export async function maybeRecordUsageAlert(userId: string): Promise<void> {
  try {
    const settings = await loadPreviewSettings(userId);
    if (!settings.usageAlerts) return;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getUsageStatus } = await import("./usage.server");
    const status = await getUsageStatus(supabaseAdmin as never, userId);
    const pct = status.tokenLimit > 0 ? (status.tokensToday / status.tokenLimit) * 100 : 0;
    const threshold = usageAlertThreshold(pct);
    if (!threshold) return;
    const day = new Date().toISOString().slice(0, 10);
    const key = `${userId}:${day}:${threshold}`;
    if (alerted.has(key)) return;
    alerted.add(key);
    if (alerted.size > 10_000) alerted.clear();
    // Read-modify-write merge, same pattern as the shell's
    // savePreviewSettings; a concurrent shell save can win and drop the
    // marker (alert then re-fires next step, never double-charges).
    const { data } = await (supabaseAdmin as any)
      .from("user_settings").select("notifications").eq("user_id", userId).maybeSingle();
    const all = data?.notifications && typeof data.notifications === "object" ? data.notifications : {};
    const preview = all.preview && typeof all.preview === "object" ? all.preview : {};
    if (preview.usageAlertPending?.day === day && preview.usageAlertPending?.threshold >= threshold) return;
    await (supabaseAdmin as any).from("user_settings").upsert(
      { user_id: userId, notifications: { ...all, preview: { ...preview, usageAlertPending: { day, threshold, pct: Math.round(pct) } } }, updated_at: new Date().toISOString() },
      { onConflict: "user_id" },
    );
    cache.delete(userId);
  } catch { /* alerts must never break metering */ }
}
