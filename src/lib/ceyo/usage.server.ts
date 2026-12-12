import { DAILY_LIMIT_MESSAGE, FREE_BOT_LIMIT, NO_ACCESS_MESSAGE, TRIAL_ENDED_MESSAGE, blockedMessage, isUsageExhausted } from "./usage";
import { dailyTokenLimitForPlan } from "@/lib/payments/plans";
import type { SupabaseClient } from "@supabase/supabase-js";
export type UsageStatus = { plan: string; isPaid: boolean; hasAccess: boolean; trialActive: boolean; trialEndsAt: string | null; trialUsed: boolean; trialEligible: boolean; trialEnded: boolean; tokensToday: number; tokenLimit: number; remainingUsd: number; stepUsd: number };
/** Owner-scoped read used by usage gates and entitlement-specific features. */
export async function getUsageStatus(db: SupabaseClient): Promise<UsageStatus> {
  const { data, error } = await db.rpc("agent_usage_status");
  if (error || !data || typeof data.isPaid !== "boolean" || !Number.isFinite(data.remainingUsd) || !Number.isFinite(data.stepUsd)) throw new Error("Could not check usage. Please try again later.");
  const trialActive = data.trialActive === true;
  const plan = typeof data.plan === "string" && data.plan ? data.plan : "free";
  const tokensToday = Number.isFinite(data.tokensToday) && data.tokensToday > 0 ? data.tokensToday : 0;
  const tokenLimit = typeof data.tokenLimit === "number" && data.tokenLimit > 0 ? data.tokenLimit : dailyTokenLimitForPlan(plan);
  // Access is decided by the database, never the browser. An active 7-day Plus
  // trial carries full Plus entitlements, so it counts as paid for gating even
  // though no card was linked and nothing was charged.
  const trialUsed = data.trialUsed === true;
  return { plan, isPaid: data.isPaid || trialActive, hasAccess: data.isPaid || trialActive || data.hasAccess === true, trialActive, trialEndsAt: typeof data.trialEndsAt === "string" ? data.trialEndsAt : null, trialUsed, trialEligible: data.trialEligible === true, trialEnded: data.trialEnded === true, tokensToday, tokenLimit, remainingUsd: data.remainingUsd, stepUsd: data.stepUsd };
}
/** Free plan includes one bot; paid plans can add more. Enforced before creating a bot,
 * team or group. Free users who already have several bots keep them — they just cannot
 * create more. Uses the caller's owner-scoped client, like every other usage check. */
export async function assertBotSlotAvailable(db: SupabaseClient, userId: string): Promise<void> {
  return assertBotSlotsAvailable(db, userId, 1);
}

/** Phase 5: the check counts EVERY bot about to be created. The old
 * single-slot check let one create_team call insert a whole team (members
 * + a ghost coordinator) past the free limit. */
export async function assertBotSlotsAvailable(db: SupabaseClient, userId: string, needed: number): Promise<void> {
  const status = await getUsageStatus(db);
  if (status.isPaid || status.trialActive) return;
  const { count, error } = await db.from("bots").select("id", { count: "exact", head: true }).eq("owner_id", userId);
  if (error) throw new Error("Could not check your bots. Please try again later.");
  if ((count ?? 0) + Math.max(1, needed) > FREE_BOT_LIMIT) throw new Error("The free plan includes one bot. Subscribe to add more bots or a team.");
}

export type NewBotRow = { name: string; description?: string; instructions: string; model?: string; look?: unknown };
const RPC_MISSING = /PGRST202|42883|does not exist|Could not find the function/i;

/**
 * Create bots atomically under the free limit when the Phase 5 SQL is
 * applied (create_bots_guarded: advisory lock per owner + count + insert in
 * one transaction, so parallel requests cannot race past the limit).
 * Fail-soft before that: the counted check above + a plain insert — still
 * correct for a single request, racy only under true concurrency, which is
 * exactly what the SQL closes. A limit refusal from the RPC is final and
 * never falls back to the insert.
 */
export async function createBotsGuarded(
  db: SupabaseClient, userId: string, bots: NewBotRow[],
): Promise<{ id: string; name: string; description: string | null }[]> {
  if (!bots.length) return [];
  const rpc = await (db as SupabaseClient<any, any, any>).rpc("create_bots_guarded", { p_bots: bots });
  if (!rpc.error && Array.isArray(rpc.data)) return rpc.data;
  if (rpc.error && /BOT_LIMIT|free plan/i.test(rpc.error.message)) {
    throw new Error("The free plan includes one bot. Subscribe to add more bots or a team.");
  }
  if (rpc.error && !RPC_MISSING.test(`${rpc.error.code ?? ""} ${rpc.error.message}`)) {
    console.warn("[bots] create_bots_guarded failed, falling back to checked insert:", rpc.error.message);
  }
  await assertBotSlotsAvailable(db, userId, bots.length);
  const { data, error } = await db.from("bots")
    .insert(bots.map((b) => ({ owner_id: userId, ...b })) as never)
    .select("id,name,description");
  if (error) throw new Error(error.message);
  return (data ?? []) as { id: string; name: string; description: string | null }[];
}
/** Owner-scoped read, also used before issuing provider access tokens. */
export async function checkUsageAvailable(db: SupabaseClient): Promise<void> {
  const data = await getUsageStatus(db);
  if (!data.hasAccess) throw new Error(blockedMessage(data));
}
export function usageFailure(error: unknown): Response {
  const message = error instanceof Error ? error.message : "Could not check usage. Please try again later.";
  return Response.json({ error: message, code: isUsageExhausted(message) ? "balance_exhausted" : "usage_unavailable" }, { status: isUsageExhausted(message) ? 402 : 503, headers: { "Cache-Control": "no-store" } });
}
/** Called only with an authenticated caller or a verified persisted job owner. */
export async function chargeUsage(userId: string, operationKey: string): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.rpc("charge_agent_usage", { p_user_id: userId, p_operation_key: operationKey });
  if (error) throw new Error("Could not check usage. Please try again later.");
  if (!data || typeof data !== "object" || Array.isArray(data) || !("ok" in data)) throw new Error("Could not check usage. Please try again later.");
  if (data.ok !== true) {
    const code = (data as { code?: string }).code;
    if (code === "daily_limit") throw new Error(DAILY_LIMIT_MESSAGE);
    if (code === "trial_ended") throw new Error(TRIAL_ENDED_MESSAGE);
    if (code === "balance_exhausted" || code === "trial_not_started" || code === "no_access") throw new Error(NO_ACCESS_MESSAGE);
    // An unrecognised refusal is an operational failure, not proof the user
    // has no access — surface it as unavailable (503), not exhausted (402).
    throw new Error("Could not check usage. Please try again later.");
  }
}
/** Count a model step's tokens toward the plan's daily limit. The RPC name is
 * legacy; the confirmed database model counts free, trial and paid usage alike. */
export async function recordDailyTokens(userId: string, tokens: number): Promise<void> {
  if (!Number.isFinite(tokens) || tokens <= 0) return;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // Cap one step at a sane ceiling so a bogus provider usage figure cannot
  // wipe out a user's whole day in one record.
  const { error } = await supabaseAdmin.rpc("record_trial_tokens", { p_user: userId, p_tokens: Math.min(Math.ceil(tokens), 2_000_000) });
  // Supabase returns errors instead of throwing; ignoring this silently
  // undercounted the daily limit whenever the RPC failed.
  if (error) throw new Error("Could not record usage.");
}
