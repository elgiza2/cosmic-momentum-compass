import { DAILY_LIMIT_MESSAGE, FREE_BOT_LIMIT, NO_ACCESS_MESSAGE, TRIAL_ENDED_MESSAGE, activePaidTier, blockedMessage, freshTrialActive, isUsageExhausted, periodEndMs, reconcileUsageStatus, type SubscriptionRow } from "./usage";
import { dailyTokenLimitForPlan, normalizePlanTier, PLAN_DAILY_TOKEN_LIMITS, type Tier } from "@/lib/payments/plans";
import { MAX_STEP_TOKENS } from "./tokenMetering";
import type { SupabaseClient } from "@supabase/supabase-js";
export type UsageStatus = { plan: string; isPaid: boolean; hasAccess: boolean; trialActive: boolean; trialEndsAt: string | null; trialUsed: boolean; trialEligible: boolean; trialEnded: boolean; tokensToday: number; tokenLimit: number; remainingUsd: number; stepUsd: number };

const truthy = (v: unknown) => v === true || v === 1 || v === "true" || v === "t";
const num = (v: unknown): number | null => { const n = Number(v); return v !== null && v !== undefined && v !== "" && Number.isFinite(n) ? n : null; };

/** Owner-scoped read used by usage gates and entitlement-specific features.
 * Pass userId when the caller has it (chat/voice routes do): entitlement
 * reads are then filtered to that account instead of relying on RLS alone —
 * an unfiltered profiles maybeSingle() returns an error (and no profile
 * grant) whenever profiles is readable beyond the owner, and an unfiltered
 * subscriptions read can miss the owner's row behind newer rows. */
export async function getUsageStatus(db: SupabaseClient, userId?: string): Promise<UsageStatus> {
  const { data, error } = await db.rpc("agent_usage_status");
  if (error || !data || typeof data !== "object") throw new Error("Could not check usage. Please try again later.");
  const rpcPaid = truthy(data.isPaid);
  // Never trust a trial flag past its own end date (stale RPC/sweep lag
  // kept expired trials on Plus): the date decides, the flag only agrees.
  const trialActive = freshTrialActive(truthy(data.trialActive), typeof data.trialEndsAt === "string" ? data.trialEndsAt : null);
  const plan = typeof data.plan === "string" && data.plan ? data.plan : "free";
  const tokensToday = Math.max(0, num(data.tokensToday) ?? 0);
  const tokenLimitRaw = num(data.tokenLimit);
  const tokenLimit = tokenLimitRaw !== null && tokenLimitRaw > 0 ? tokenLimitRaw : dailyTokenLimitForPlan(plan);
  // Access is decided by the database, never the browser. An active 7-day Plus
  // trial carries full Plus entitlements, so it counts as paid for gating even
  // though no card was linked and nothing was charged.
  const base: UsageStatus = { plan, isPaid: rpcPaid || trialActive, hasAccess: rpcPaid || trialActive || truthy(data.hasAccess), trialActive, trialEndsAt: typeof data.trialEndsAt === "string" ? data.trialEndsAt : null, trialUsed: truthy(data.trialUsed), trialEligible: truthy(data.trialEligible), trialEnded: truthy(data.trialEnded) || (truthy(data.trialActive) && !trialActive), tokensToday, tokenLimit, remainingUsd: num(data.remainingUsd) ?? 0, stepUsd: num(data.stepUsd) ?? 0.01 };
  // Entitlement reconciliation: the RPC alone sent subscribed accounts to
  // the free cap (null period end, legacy plan spelling, profile-only grant).
  // Reconcile whenever the RPC classifies the account as FREE — not only once
  // it is already capped. The old capped-only check left a misclassified
  // subscriber looking free (bot limit, video minute, settings) until the
  // free cap interrupted a turn mid-flight, and left tokensToday=0/missing
  // RPC answers (legacy shape) completely unreconciled. A paid RPC answer
  // under its limit needs no extra reads. Any read failure keeps the RPC
  // answer (reconciled with whatever sources did succeed).
  const needsEntitlement = !rpcPaid || !base.hasAccess || base.tokensToday >= base.tokenLimit || base.trialEnded;
  if (!needsEntitlement) return reconcileUsageStatus(base, [], null);
  try {
    const ent = await fetchEntitlement(db as SupabaseClient<any, any, any>, userId);
    return reconcileUsageStatus(base, ent.rows, ent.profilePlan, Date.now(), ent.profileTrialEndsAt);
  } catch (e) { console.warn("[usage] entitlement reconcile failed:", e instanceof Error ? e.message : e); return reconcileUsageStatus(base, [], null); }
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
  const status = await getUsageStatus(db, userId);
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
export async function checkUsageAvailable(db: SupabaseClient, userId?: string): Promise<void> {
  const data = await getUsageStatus(db, userId);
  if (!data.hasAccess) throw new Error(blockedMessage(data));
}
export function usageFailure(error: unknown): Response {
  const message = error instanceof Error ? error.message : "Could not check usage. Please try again later.";
  return Response.json({ error: message, code: isUsageExhausted(message) ? "balance_exhausted" : "usage_unavailable" }, { status: isUsageExhausted(message) ? 402 : 503, headers: { "Cache-Control": "no-store" } });
}
const EXHAUSTION_CODES = new Set(["daily_limit", "trial_ended", "balance_exhausted", "trial_not_started", "no_access", "insufficient_credits", "quota_exceeded", "limit_reached"]);
/** Called only with an authenticated caller or a verified persisted job owner. */
export async function chargeUsage(userId: string, operationKey: string): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.rpc("charge_agent_usage", { p_user_id: userId, p_operation_key: operationKey });
  if (error) throw new Error("Could not check usage. Please try again later.");
  if (!data || typeof data !== "object" || Array.isArray(data) || !("ok" in data)) throw new Error("Could not check usage. Please try again later.");
  if (data.ok !== true) {
    const code = String((data as { code?: string }).code ?? "");
    if (EXHAUSTION_CODES.has(code)) {
      // A subscribed account must never be stopped by the FREE cap — under
      // ANY exhaustion code. The paid override used to run only for
      // code="daily_limit"; the live RPC also refuses with
      // balance_exhausted / no_access / trial_ended (legacy USD-ledger and
      // trial vocabulary), and those paths threw straight past the
      // reconciliation, so a paid account still hit the limit message.
      // If the real entitlement is paid and today's tokens are under the
      // PAID cap, the RPC applied the wrong limit — allow the step. Over
      // the paid cap still stops, with the daily-limit message (never
      // "you're on the free plan" / "your trial ended" for a subscriber).
      // No credit is granted or changed.
      const paid = await paidCapState(supabaseAdmin, userId, data as Record<string, unknown>);
      if (paid?.hasRoom) return;
      // Paid, but today's token count could not be read: unknown usage is
      // not zero usage. Fail closed as unavailable instead of letting an
      // exhausted account through on a broken read (fail-open quota).
      if (paid?.unknownTokens) throw new Error("Could not check usage. Please try again later.");
      if (paid) throw new Error(DAILY_LIMIT_MESSAGE);
      // Free is permanent: legacy charge RPC refuses free accounts as
      // trial/no-access. Allow while under the free daily cap.
      const freeTokens = num((data as Record<string, unknown>).tokensToday) ?? await readTokensToday(supabaseAdmin, userId).catch(() => null);
      if (freeTokens !== null && freeTokens < PLAN_DAILY_TOKEN_LIMITS.free) return;
      if (freeTokens !== null) throw new Error(DAILY_LIMIT_MESSAGE);
      if (code === "trial_ended") throw new Error(TRIAL_ENDED_MESSAGE);
      if (code === "daily_limit" || code === "quota_exceeded" || code === "limit_reached") throw new Error(DAILY_LIMIT_MESSAGE);
      throw new Error(NO_ACCESS_MESSAGE);
    }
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
  // wipe out a user's whole day in one record. The old ceiling was a full
  // top-tier day: one bad figure ended anyone's day. A real metered step
  // (visible output + bounded reasoning + new input) stays far below this.
  // Chunked: one call/step stays capped, but a long voice call legitimately
  // exceeds one step ceiling and must count in full, not truncate silently.
  let remaining = Math.ceil(tokens);
  while (remaining > 0) {
    const chunk = Math.min(remaining, MAX_STEP_TOKENS);
    const { error } = await supabaseAdmin.rpc("record_trial_tokens", { p_user: userId, p_tokens: chunk });
    // Supabase returns errors instead of throwing; ignoring this silently
    // undercounted the daily limit whenever the RPC failed.
    if (error) throw new Error("Could not record usage.");
    remaining -= chunk;
  }
  // Usage-alerts consumer: crossing 80%/95% of today's limit records a
  // pending alert the client notifier displays (usageAlerts setting).
  // Fire-and-forget; metering already succeeded above.
  void import("./previewSettings.server")
    .then((m) => m.maybeRecordUsageAlert(userId))
    .catch(() => undefined);
}

export type Entitlement = { rows: SubscriptionRow[]; profilePlan: string | null; profileTrialEndsAt: string | null };

/** Shared entitlement read: subscriptions + profile + recent paid orders,
 * in parallel, each source fail-soft on its own (one slow/missing source
 * must not discard the others — the old sequential read under one 2.5s
 * timeout dropped a profile grant whenever the subscriptions query hung).
 * Column sets degrade rich -> known -> minimal because live schemas differ
 * (status/tier/product_id exist in some, not in the generated types); the
 * minimal query must not order by created_at, which may be the missing
 * column that made the richer queries fail. */
export async function fetchEntitlement(db: SupabaseClient<any, any, any>, userId?: string): Promise<Entitlement> {
  const ownerId = userId ?? await resolveOwnerId(db);
  const [rows, profile, orders] = await Promise.all([
    readSubscriptions(db, ownerId).catch(() => [] as SubscriptionRow[]),
    readProfile(db, ownerId).catch(() => ({ plan: null, trialEndsAt: null })),
    ownerId ? readPaidOrders(db, ownerId).catch(() => [] as SubscriptionRow[]) : Promise.resolve([] as SubscriptionRow[]),
  ]);
  return { rows: [...rows, ...orders], profilePlan: profile.plan, profileTrialEndsAt: profile.trialEndsAt };
}

async function resolveOwnerId(db: SupabaseClient<any, any, any>): Promise<string | undefined> {
  try {
    if (typeof db.auth?.getUser !== "function") return undefined;
    const { data } = await withTimeout(db.auth.getUser(), 1_500);
    return data?.user?.id ?? undefined;
  } catch { return undefined; }
}

async function readSubscriptions(db: SupabaseClient<any, any, any>, userId?: string): Promise<SubscriptionRow[]> {
  if (typeof db.from !== "function") return [];
  const attempts = [
    "plan,tier,product_id,provider,interval,status,amount,amount_cents,current_period_end,expires_at,end_date,next_billing_date,created_at",
    "plan,provider,interval,status,current_period_end,created_at",
    "plan,provider,interval,current_period_end,created_at",
    "plan,current_period_end",
    "plan",
  ];
  for (const cols of attempts) {
    try {
      let q = db.from("subscriptions").select(cols);
      if (userId) q = q.eq("user_id", userId);
      if (cols.includes("created_at")) q = q.order("created_at", { ascending: false });
      const res = await withTimeout(q.limit(10), 2_500);
      if (!res.error) return (res.data ?? []) as SubscriptionRow[];
    } catch { /* try the next column set */ }
  }
  console.warn("[usage] subscriptions read failed on every column set");
  return [];
}

async function readProfile(db: SupabaseClient<any, any, any>, userId?: string): Promise<{ plan: string | null; trialEndsAt: string | null }> {
  if (typeof db.from !== "function") return { plan: null, trialEndsAt: null };
  for (const cols of ["plan,trial_ends_at", "plan"]) {
    try {
      let q = db.from("profiles").select(cols);
      if (userId) q = q.eq("id", userId);
      // limit(2), not maybeSingle(): unfiltered, maybeSingle errors when
      // profiles is readable beyond the owner and the grant was lost.
      // Exactly one visible row is the owner under RLS; more than one
      // means we cannot tell which is ours, so grant nothing from it.
      const res = await withTimeout(q.limit(2), 2_500);
      if (!res.error) {
        const rows = (res.data ?? []) as { plan?: string; trial_ends_at?: string }[];
        if (rows.length !== 1) return { plan: null, trialEndsAt: null };
        return { plan: rows[0].plan ?? null, trialEndsAt: rows[0].trial_ends_at ?? null };
      }
    } catch { /* try the next column set */ }
  }
  return { plan: null, trialEndsAt: null };
}

/** A recently PAID subscription order is proof of payment even when the
 * subscription/profile write lagged or failed (settle is a separate RPC).
 * Bounded to the purchased interval (+ grace) so an old order never grants
 * forever, and gift orders never subscribe the purchaser. */
async function readPaidOrders(db: SupabaseClient<any, any, any>, userId: string): Promise<SubscriptionRow[]> {
  if (typeof db.from !== "function") return [];
  // Providers do not all write status="paid" (Kashier/Dodo also write
  // completed/succeeded/approved); filtering on "paid" alone missed those
  // subscribers entirely. Read recent orders and accept every paid
  // spelling in JS, so a newer pending attempt cannot hide a paid one.
  let q = db.from("payment_orders").select("tier,interval,status,purpose,provider,updated_at,created_at");
  q = q.eq("user_id", userId);
  const res = await withTimeout(q.order("updated_at", { ascending: false }).limit(20), 2_500);
  if (res.error || !Array.isArray(res.data)) return [];
  const PAID_ORDER_STATUSES = new Set(["paid", "completed", "complete", "success", "succeeded", "successful", "approved", "verified", "confirmed", "settled"]);
  const now = Date.now();
  const rows: SubscriptionRow[] = [];
  for (const o of res.data as Record<string, unknown>[]) {
    if (!PAID_ORDER_STATUSES.has(String(o.status ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_"))) continue;
    if (String(o.purpose ?? "subscription").toLowerCase() === "gift") continue;
    const paidAt = periodEndMs((o.created_at ?? o.updated_at) as string | null); // created_at: a later row update must not extend entitlement
    if (paidAt === null) continue;
    const days = String(o.interval ?? "").toLowerCase().startsWith("year") ? 373 : 38;
    const end = paidAt + days * 86_400_000;
    if (end <= now) continue;
    rows.push({ plan: typeof o.tier === "string" ? o.tier : null, provider: typeof o.provider === "string" ? o.provider : null, interval: typeof o.interval === "string" ? o.interval : null, status: "paid", current_period_end: new Date(end).toISOString() });
  }
  return rows;
}

/** Paid entitlement + today's tokens vs that plan's cap, or null when the
 * account is genuinely not paid. The charge RPC payload itself may carry
 * plan/isPaid/tokensToday — trust those hints too, since the RPC is the one
 * that just capped the account; its token count is authoritative for its
 * own day boundary when present. */
async function paidCapState(admin: SupabaseClient<any, any, any>, userId: string, rpcData?: Record<string, unknown>): Promise<{ tier: Tier; tokens: number; limit: number; hasRoom: boolean; unknownTokens: boolean } | null> {
  try {
    if (typeof admin.from !== "function") return null;
    const hintedTokens = num(rpcData?.tokensToday);
    const [ent, dbTokens] = await Promise.all([
      fetchEntitlement(admin, userId),
      hintedTokens !== null && hintedTokens > 0 ? Promise.resolve(hintedTokens) : readTokensToday(admin, userId),
    ]);
    let tier = activePaidTier(ent.rows, ent.profilePlan, Date.now(), ent.profileTrialEndsAt);
    if (!tier && rpcData) {
      const t = normalizePlanTier(typeof rpcData.plan === "string" ? rpcData.plan : null);
      if (t !== "free") tier = t;
      else if (truthy(rpcData.isPaid) || truthy(rpcData.trialActive)) tier = "plus";
    }
    if (!tier) return null;
    const knownTokens = dbTokens ?? hintedTokens;
    const tokens = knownTokens ?? 0;
    // Floored at the free cap: Plus (250k) sat below free (500k), so a
    // subscriber was stopped earlier than a free account.
    const limit = dailyTokenLimitForPlan(tier);
    return { tier, tokens, limit, unknownTokens: knownTokens === null, hasRoom: knownTokens !== null && Number.isFinite(tokens) && tokens < limit };
  } catch { return null; }
}

async function readTokensToday(admin: SupabaseClient<any, any, any>, userId: string): Promise<number | null> {
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const read = async (usageDay: string) => {
    const res = await admin.from("trial_token_usage").select("tokens").eq("user_id", userId).eq("usage_day", usageDay).maybeSingle();
    if (res.error) return null;
    const n = Number((res.data as { tokens?: number } | null)?.tokens ?? 0);
    return Number.isFinite(n) ? n : null;
  };
  const today = await read(day(0));
  if (today === null) return null;
  // Day-boundary guard: if the RPC's day runs ahead of UTC (e.g. Cairo),
  // its counter row is dated tomorrow and today's row is yesterday's
  // exhausted count. A tomorrow row under the cap proves the new day.
  if (today > 0) {
    const tomorrow = await read(day(1)).catch(() => null);
    if (tomorrow !== null && tomorrow < today) return tomorrow;
  }
  return today;
}

// PromiseLike, not Promise: Supabase query builders are thenables without
// catch/finally, so Promise<T> rejected them at type-check time.
function withTimeout<T>(p: PromiseLike<T>, ms: number): Promise<T> {
  return Promise.race([Promise.resolve(p), new Promise<T>((_, reject) => setTimeout(() => reject(new Error("entitlement check timed out")), ms))]);
}
