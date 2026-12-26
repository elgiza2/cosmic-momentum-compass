/**
 * @doc Server observability: model/agent traces + server errors + funnel.
 *
 * Sinks (all fail-soft, all no-op until their keys exist — activation steps
 * and card-gated blockers are in docs/observability.md):
 *  - Langfuse ingestion API ($2k startup credit): one trace per agent turn,
 *    one generation per model step. Metadata only by default (provider,
 *    model, latency, step, status) — prompt/reply content is NEVER sent;
 *    there is no content-capture switch to enable.
 *  - Sentry envelope API ($5k startup credit, card-gated): server errors
 *    (providers-down, agent failures) with the same DSN as the browser.
 *  - Mixpanel server events: signup/payment/first-task truth from the
 *    server, deduped against browser events by $insert_id when provided.
 *  - Future AGI ($6k, card-gated): sampled quality eval via the existing
 *    futureAgiCore gate — stays OFF until card approval, by design.
 *
 * Keys follow the house rule: Supabase provider_api_keys pool first
 * (providers langfuse_public/langfuse_secret/mixpanel), env fallback.
 */
import { OBS_EVENTS, sampled, sanitizeProps } from "./events";
import { getProviderKey } from "../keys/providerKey.server";

type FetchLike = typeof fetch;

async function poolOrEnv(provider: string, envName: string): Promise<string | null> {
  const fromPool = await getProviderKey(provider as never).catch(() => null);
  return fromPool || process.env[envName]?.trim() || null;
}

export interface AgentStepTrace {
  conversationId?: string;
  userId?: string;
  botId?: string | null;
  provider: string;
  model: string;
  step?: number;
  latencyMs?: number;
  status?: "ok" | "error" | "providers_down";
  toolCount?: number;
}

/** Pure Langfuse ingestion payload builder (tested, no network). */
export function langfuseBatch(trace: AgentStepTrace, now = new Date()) {
  // One trace per turn; conversation groups via sessionId. Reusing the
  // conversation id as trace id merged every turn into a single trace.
  const traceId = crypto.randomUUID();
  const ts = now.toISOString();
  const started = new Date(now.getTime() - Math.max(0, trace.latencyMs || 0)).toISOString();
  const meta = sanitizeProps({
    provider: trace.provider,
    model: trace.model,
    step: trace.step,
    latency_ms: trace.latencyMs,
    status: trace.status || "ok",
    tool_count: trace.toolCount,
    bot_id: trace.botId || undefined,
  });
  return {
    batch: [
      {
        id: crypto.randomUUID(),
        type: "trace-create",
        timestamp: ts,
        body: {
          id: traceId,
          name: "ceyo-agent-turn",
          userId: trace.userId,
          sessionId: trace.conversationId,
          metadata: meta,
          tags: ["ceyo", trace.provider],
        },
      },
      {
        id: crypto.randomUUID(),
        type: "generation-create",
        timestamp: ts,
        body: {
          id: crypto.randomUUID(),
          traceId,
          name: `${trace.provider}:${trace.model}`,
          model: trace.model,
          startTime: started,
          endTime: ts,
          level: trace.status && trace.status !== "ok" ? "ERROR" : "DEFAULT",
          metadata: meta,
        },
      },
    ],
  };
}

/** Fire-and-forget agent/model trace. Never blocks or breaks chat. */
export async function traceAgentStep(trace: AgentStepTrace, fetchFn: FetchLike = fetch) {
  try {
    // Data-sharing consumer: owner turned improvement signals off in
    // Settings > Data sharing -> no Langfuse trace for their steps.
    const { sharingAllowed } = await import("@/lib/ceyo/previewSettings.server");
    if (!(await sharingAllowed(trace.userId))) return;
    const rate = Number(process.env.LANGFUSE_SAMPLE_RATE || "1");
    if (!sampled(Number.isFinite(rate) ? rate : 1, trace.conversationId || trace.model)) return;
    const [pub, secret] = await Promise.all([
      poolOrEnv("langfuse_public", "LANGFUSE_PUBLIC_KEY"),
      poolOrEnv("langfuse_secret", "LANGFUSE_SECRET_KEY"),
    ]);
    if (!pub || !secret) return;
    const host = (process.env.LANGFUSE_HOST || "https://cloud.langfuse.com").replace(/\/$/, "");
    await fetchFn(`${host}/api/public/ingestion`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Basic ${Buffer.from(`${pub}:${secret}`).toString("base64")}`,
      },
      body: JSON.stringify(langfuseBatch(trace)),
      signal: AbortSignal.timeout(4000),
    }).catch(() => undefined);
  } catch {
    /* observability must never break the product */
  }
}

/** Pure Sentry envelope builder from a DSN (tested, no network). */
export function sentryEnvelope(dsn: string, message: string, extra?: Record<string, unknown>) {
  const url = new URL(dsn);
  const projectId = url.pathname.replace(/\//g, "");
  const eventId = crypto.randomUUID().replace(/-/g, "");
  const header = JSON.stringify({ event_id: eventId, dsn });
  const itemHeader = JSON.stringify({ type: "event" });
  const payload = JSON.stringify({
    event_id: eventId,
    timestamp: Date.now() / 1000,
    platform: "node",
    level: "error",
    logger: "ceyo-server",
    message: { formatted: message.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]").replace(/https?:\/\/\S+/g, "[url]").slice(0, 500) },
    extra: sanitizeProps(extra),
    environment: process.env.NODE_ENV || "production",
  });
  return {
    url: `${url.origin}/api/${projectId}/envelope/`,
    body: `${header}\n${itemHeader}\n${payload}`,
    publicKey: url.username,
  };
}

/** Server error -> Sentry (same project as browser). Fail-soft. */
export async function captureServerError(
  message: string,
  extra?: Record<string, unknown>,
  fetchFn: FetchLike = fetch,
) {
  try {
    const dsn = process.env.SENTRY_DSN?.trim() || process.env.VITE_SENTRY_DSN?.trim();
    if (!dsn) return;
    const env = sentryEnvelope(dsn, message, extra);
    await fetchFn(env.url, {
      method: "POST",
      headers: {
        "content-type": "application/x-sentry-envelope",
        "x-sentry-auth": `Sentry sentry_version=7, sentry_client=ceyo-server/1.0, sentry_key=${env.publicKey}`,
      },
      body: env.body,
      signal: AbortSignal.timeout(4000),
    }).catch(() => undefined);
  } catch {
    /* ignore */
  }
}

/** Server-side funnel truth (signup/payment/first task) -> Mixpanel.
 * `insertId` makes retries/replays dedupe in Mixpanel instead of
 * double-counting: pass a deterministic id (order id, user id) for
 * once-per-entity events. Fail-soft: no token = silent no-op. */
export async function trackServerEvent(
  event: string,
  userId: string | undefined,
  props?: Record<string, unknown>,
  fetchFn: FetchLike = fetch,
  insertId?: string,
) {
  try {
    // Data-sharing consumer (see traceAgentStep): no Mixpanel event
    // for a user who opted out. Anonymous/server events still send.
    const { sharingAllowed } = await import("@/lib/ceyo/previewSettings.server");
    if (!(await sharingAllowed(userId))) return;
    const token = await poolOrEnv("mixpanel", "MIXPANEL_TOKEN");
    if (!token) return;
    await fetchFn("https://api.mixpanel.com/track?ip=0", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify([
        {
          event,
          properties: {
            // Sanitized props first: a caller prop named distinct_id/time/
            // $insert_id must never override the identity/dedupe fields.
            ...sanitizeProps(props),
            token,
            distinct_id: userId || "server",
            time: Math.floor(Date.now() / 1000),
            $insert_id: insertId || crypto.randomUUID(),
            source: "server",
          },
        },
      ]),
      signal: AbortSignal.timeout(4000),
    }).catch(() => undefined);
  } catch {
    /* ignore */
  }
}

// Once-per-user funnel events (signup_completed, first_task) have no
// server-side "already fired" column, so guard in-process AND send a
// deterministic $insert_id for cross-instance dedupe in Mixpanel.
// The set is bounded; losing it on restart only re-sends the same
// insert_id, which Mixpanel dedupes.
const funnelOnceSeen = new Set<string>();
export async function trackServerFunnelOnce(
  event: string,
  userId: string | undefined,
  props?: Record<string, unknown>,
) {
  if (!userId) return;
  const key = `${event}:${userId}`;
  if (funnelOnceSeen.has(key)) return;
  // Do not consume the once-guard while unconfigured, or the event is
  // lost forever for this user once keys are added.
  const token = await poolOrEnv("mixpanel", "MIXPANEL_TOKEN").catch(() => null);
  if (!token) return;
  if (funnelOnceSeen.size > 10_000) funnelOnceSeen.clear();
  funnelOnceSeen.add(key);
  await trackServerEvent(event, userId, props, fetch, key);
}

/** All-providers-down: one call fans out to Sentry + Langfuse + Mixpanel. */
export function reportProvidersDown(detail: string, ctx: { conversationId?: string; userId?: string }) {
  void captureServerError(`[agentLoop] all providers down: ${detail.slice(0, 300)}`, {
    conversation_id: ctx.conversationId,
  });
  void traceAgentStep({
    conversationId: ctx.conversationId,
    userId: ctx.userId,
    provider: "none",
    model: "none",
    status: "providers_down",
  });
  void trackServerEvent(OBS_EVENTS.providersDown, ctx.userId, {});
}
