/**
 * Provider/model resilience primitives (pure, no I/O): failure
 * classification, circuit-breaker cooldowns, bounded retry backoff,
 * health-aware candidate ordering with smart distribution, and the
 * all-providers-down result the chat/task layers surface to the user.
 *
 * Health state itself lives in the `provider_api_keys` pool columns
 * (status / failure_count / cooldown_until / last_error / last_used_at);
 * these helpers only decide what to write there and in which order the
 * candidates are tried. Env-only keys (no pool row) keep the same state
 * in process memory in cerebrasKey.ts.
 */
export type ProviderFailure = "invalid_key" | "exhausted" | "rate_limit" | "temporary" | "request_error";
/** Never substitute another key to bypass a provider's rate/account limit. */
export function classifyProviderFailure(status: number, exhausted = false): ProviderFailure {
  // 403 is how several providers report a revoked/forbidden key or a model
  // the account may not use; treating it as a request error meant one such
  // key killed the whole reply and was never rotated or cooled down.
  if (status === 401 || status === 403) return "invalid_key";
  if (status === 402 || exhausted) return "exhausted";
  if (status === 429) return "rate_limit";
  if (status >= 500 || status === 0 || status === 408) return "temporary";
  return "request_error";
}
export function canUseAuthorizedBackup(failure: ProviderFailure, providerAllowsIndependentBackup: boolean) {
  return providerAllowsIndependentBackup && (failure === "invalid_key" || failure === "exhausted" || failure === "temporary");
}

const MIN = 60_000;
/** ±20% jitter so many keys failing together do not all probe at once. */
function jitter(ms: number, rand: () => number): number {
  return Math.round(ms * (0.8 + rand() * 0.4));
}

/**
 * Circuit-breaker cooldown for one provider+key after a failure.
 * - 401/403/402 (auth/billing): long — retrying cannot fix a revoked key
 *   or an empty balance, so the breaker opens for 30m and doubles per
 *   consecutive failure up to 6h. After that the key is a half-open probe.
 * - 429 (rate/quota): medium — 5m doubling to 1h; a provider Retry-After
 *   is honoured inside [30s, 1h].
 * - 5xx / network (status 0) / 408: short — 30s doubling to 10m.
 * - Request-shaped errors (400/404/422…): 0 — they say nothing about the key.
 * `failureCount` is the count AFTER this failure (1 = first strike).
 */
export function cooldownMsForStatus(
  status: number,
  failureCount = 1,
  retryAfterSeconds?: number,
  rand: () => number = Math.random,
): number {
  const strikes = Math.max(1, Math.floor(failureCount) || 1);
  const escalate = (base: number, cap: number) => Math.min(cap, base * 2 ** Math.min(strikes - 1, 10));
  const retryAfterMs =
    retryAfterSeconds && Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
      ? retryAfterSeconds * 1000
      : undefined;
  if (status === 401 || status === 403 || status === 402) {
    const base = escalate(30 * MIN, 6 * 60 * MIN);
    // A short Retry-After never shortens a billing/auth cooldown.
    return Math.min(6 * 60 * MIN, jitter(retryAfterMs ? Math.max(base, Math.min(retryAfterMs, 6 * 60 * MIN)) : base, rand));
  }
  if (status === 429) {
    if (retryAfterMs) return Math.min(60 * MIN, jitter(Math.min(60 * MIN, Math.max(30_000, retryAfterMs)), rand));
    return Math.min(60 * MIN, jitter(escalate(5 * MIN, 60 * MIN), rand));
  }
  if (status >= 500 || status === 0 || status === 408) {
    if (retryAfterMs) return Math.min(10 * MIN, jitter(Math.min(10 * MIN, Math.max(10_000, retryAfterMs)), rand));
    return Math.min(10 * MIN, jitter(escalate(30_000, 10 * MIN), rand));
  }
  return 0;
}

/** Bounded exponential backoff with jitter for in-request retries. */
export function retryBackoffMs(attempt: number, rand: () => number = Math.random): number {
  const base = Math.min(30_000, 1000 * 2 ** Math.max(0, Math.floor(attempt) || 0));
  return Math.round(base * (0.75 + rand() * 0.5));
}

/** The pool health fields ordering decisions are allowed to use. */
export interface CandidateHealth {
  failure_count?: number | null;
  cooldown_until?: string | null;
  last_used_at?: string | null;
}

/**
 * 0 = healthy (no recent failure, not cooling) — tried first.
 * 1 = half-open (breaker cooldown expired after failures) — a probe,
 *     tried after every healthy candidate so a still-dead primary
 *     (e.g. Meta on upstream_402) never delays a working fallback,
 *     yet is retried and returns to primary on its first success
 *     (success resets failure_count).
 * 2 = cooling (breaker open) — last resort only, soonest expiry first,
 *     so a request probes instead of dying when everything is cooling.
 */
export function healthBucket(c: CandidateHealth, now = Date.now()): 0 | 1 | 2 {
  const cd = c.cooldown_until ? new Date(c.cooldown_until).getTime() : NaN;
  if (Number.isFinite(cd) && cd > now) return 2;
  return (c.failure_count ?? 0) > 0 ? 1 : 0;
}

function lastUsedMs(c: CandidateHealth): number {
  const t = c.last_used_at ? new Date(c.last_used_at).getTime() : NaN;
  return Number.isFinite(t) ? t : -Infinity; // never used = least recently used
}

/** Health order inside one bucket+tier: fewer failures, then LRU. */
export function compareCandidateHealth(a: CandidateHealth, b: CandidateHealth, now = Date.now()): number {
  const bucket = healthBucket(a, now) - healthBucket(b, now);
  if (bucket) return bucket;
  if (healthBucket(a, now) === 2) {
    const expiry = (a.cooldown_until ? new Date(a.cooldown_until).getTime() : Infinity)
      - (b.cooldown_until ? new Date(b.cooldown_until).getTime() : Infinity);
    if (expiry) return expiry;
  }
  const failures = (a.failure_count ?? 0) - (b.failure_count ?? 0);
  if (failures) return failures;
  return lastUsedMs(a) - lastUsedMs(b);
}

export interface DistributeOptions<T> {
  /** Provider group a candidate belongs to (e.g. "meta", "gemini"). */
  groupOf: (item: T) => string;
  /** Lower = preferred provider tier (Meta 0 when healthy). */
  tierOf: (item: T) => number;
  healthOf: (item: T) => CandidateHealth;
  /** Group whose first healthy candidate always leads (primary intent). */
  primaryGroup?: string;
  now?: number;
}

/**
 * Smart distribution across every configured provider+key:
 * healthy candidates first, then half-open probes, then cooling
 * last-resorts. Inside the healthy bucket the primary provider leads
 * (Meta first when healthy), then candidates round-robin across the
 * remaining provider groups (groups in tier order, keys inside a group
 * least-recently-used first) so load spreads over providers and a
 * whole-provider outage is discovered after one key, not after every
 * key of that provider. Half-open/cooling buckets keep tier order.
 */
export function distributeCandidates<T>(items: readonly T[], opts: DistributeOptions<T>): T[] {
  const now = opts.now ?? Date.now();
  const byBucket: T[][] = [[], [], []];
  for (const item of items) byBucket[healthBucket(opts.healthOf(item), now)].push(item);
  const sortGroup = (list: T[]) =>
    [...list].sort((a, b) =>
      opts.tierOf(a) - opts.tierOf(b) || compareCandidateHealth(opts.healthOf(a), opts.healthOf(b), now));
  // Cooling last-resorts probe soonest-expiring first, whatever the tier.
  const sortCooling = (list: T[]) =>
    [...list].sort((a, b) =>
      compareCandidateHealth(opts.healthOf(a), opts.healthOf(b), now) || opts.tierOf(a) - opts.tierOf(b));
  const healthy = byBucket[0];
  let orderedHealthy: T[];
  if (!healthy.length) {
    orderedHealthy = [];
  } else {
    const groups = new Map<string, T[]>();
    for (const item of sortGroup(healthy)) {
      const g = opts.groupOf(item);
      const list = groups.get(g);
      if (list) list.push(item); else groups.set(g, [item]);
    }
    const groupOrder = [...groups.keys()]; // tier order from the sort above
    orderedHealthy = [];
    // Primary intent: the first healthy primary key leads; its remaining
    // keys join the round-robin like everyone else.
    if (opts.primaryGroup && groups.has(opts.primaryGroup)) {
      orderedHealthy.push(groups.get(opts.primaryGroup)!.shift()!);
      if (!groups.get(opts.primaryGroup)!.length) groups.delete(opts.primaryGroup);
    }
    let remaining = [...groups.values()].reduce((n, l) => n + l.length, 0);
    while (remaining > 0) {
      for (const g of groupOrder) {
        const list = groups.get(g);
        if (list?.length) { orderedHealthy.push(list.shift()!); remaining--; }
      }
    }
  }
  return [...orderedHealthy, ...sortGroup(byBucket[1]), ...sortCooling(byBucket[2])];
}

/** Plain-language paused update, Arabic when the user wrote Arabic. */
export function allProvidersDownMessage(
  userTextOrLang: string,
  opts: { continuing?: boolean } = {},
): string {
  const arabic = /^ar\b/i.test(userTextOrLang) || /[\u0600-\u06FF]/.test(userTextOrLang);
  if (arabic) {
    return opts.continuing
      ? "أنا واقف مؤقتاً دلوقتي لأن كل مصادر الذكاء اللي بشتغل بيها مش بترد. طلبك محفوظ ومش هيضيع، وهكمّل لوحدي أول ما مصدر منهم يرجع — مش محتاج تبعته تاني."
      : "أنا واقف مؤقتاً دلوقتي لأن كل مصادر الذكاء اللي بشتغل بيها مش بترد. رسالتك وصلتني ومحفوظة، جرّب تبعت أي حاجة بعد شوية وهكمّل معاك من نفس النقطة.";
  }
  return opts.continuing
    ? "I'm paused for a moment because none of the AI sources I work with are responding. Your request is saved and won't be lost — I'll continue on my own as soon as one of them is back, no need to send it again."
    : "I'm paused for a moment because none of the AI sources I work with are responding. Your message reached me and is saved — send anything in a little while and I'll pick up right where we left off.";
}

export interface AllProvidersDownInfo {
  /** Provider names actually tried, in order (names only, never keys). */
  providersTried: string[];
  /** Last upstream status seen, when there was one. */
  lastStatus?: number;
  /** Soonest breaker expiry / suggested retry delay, when known. */
  retryAfterMs?: number;
  /** Diagnostic detail for logs; never shown to the user as-is. */
  detail?: string;
}

/**
 * Provider-layer result for "every configured source failed in this
 * request". Retryable by design: background-task machinery should mark
 * the job waiting/queued with `retryAfterMs` instead of failed, and
 * chat should show `userMessage(userText)` as a bot update instead of
 * dying silently. `message` stays diagnostic for logs.
 */
export class AllProvidersDownError extends Error {
  readonly code = "all_providers_down" as const;
  readonly retryable = true as const;
  readonly providersTried: string[];
  readonly lastStatus?: number;
  readonly retryAfterMs?: number;
  constructor(info: AllProvidersDownInfo = { providersTried: [] }) {
    super(info.detail || `All AI providers are unavailable (tried: ${info.providersTried.join(", ") || "none configured"})`);
    this.name = "AllProvidersDownError";
    this.providersTried = info.providersTried;
    this.lastStatus = info.lastStatus;
    this.retryAfterMs = info.retryAfterMs;
  }
  userMessage(userTextOrLang: string, continuing = false): string {
    return allProvidersDownMessage(userTextOrLang, { continuing });
  }
}

export function isAllProvidersDown(error: unknown): error is AllProvidersDownError {
  return error instanceof AllProvidersDownError
    || (typeof error === "object" && error !== null
      && (error as { code?: unknown }).code === "all_providers_down");
}
