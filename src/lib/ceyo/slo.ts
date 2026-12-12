/**
 * Phase 7 basic SLOs — measured from real events only, no paid service.
 *
 * Events (recorded fail-soft into public.slo_events once
 * docs/sql/20261212-scale-phase7.sql is applied; before that the insert is a
 * logged no-op and nothing user-facing changes):
 *  - chat_first_reply: request accepted -> first visible reply event (ms)
 *  - call_start:       call token request -> token minted / honest failure
 *  - send_failed:      client message insert failed (duration = attempt ms)
 *
 * Alert thresholds (documented, checked by the SQL in the phase-7 file):
 *  - chat_first_reply p95 > 20s over 1h, or error rate > 5%
 *  - call_start p95 > 8s over 1h, or failure rate > 10%
 *  - send_failed rate > 2% of sends over 1h (send_failed / chat_first_reply)
 */
export type SloEvent = "chat_first_reply" | "call_start" | "send_failed";

export const SLO_THRESHOLDS: Record<SloEvent, { p95Ms: number; maxErrorRate: number }> = {
  chat_first_reply: { p95Ms: 20_000, maxErrorRate: 0.05 },
  call_start: { p95Ms: 8_000, maxErrorRate: 0.1 },
  send_failed: { p95Ms: 20_000, maxErrorRate: 0.02 },
};

export type SloSample = { event: SloEvent; durationMs: number; ok: boolean };

export function percentile(values: number[], p: number): number | null {
  const clean = values.filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  if (!clean.length) return null;
  const rank = Math.min(clean.length - 1, Math.max(0, Math.ceil((p / 100) * clean.length) - 1));
  return clean[rank];
}

export function sloBreaches(samples: SloSample[]): Array<{ event: SloEvent; p95: number | null; errorRate: number; reason: string }> {
  const out: Array<{ event: SloEvent; p95: number | null; errorRate: number; reason: string }> = [];
  for (const event of Object.keys(SLO_THRESHOLDS) as SloEvent[]) {
    const rows = samples.filter((s) => s.event === event);
    if (!rows.length) continue;
    const p95 = percentile(rows.map((r) => r.durationMs), 95);
    const errorRate = rows.filter((r) => !r.ok).length / rows.length;
    const t = SLO_THRESHOLDS[event];
    if (p95 != null && p95 > t.p95Ms) out.push({ event, p95, errorRate, reason: `p95 ${Math.round(p95)}ms > ${t.p95Ms}ms` });
    else if (errorRate > t.maxErrorRate) out.push({ event, p95, errorRate, reason: `error rate ${(errorRate * 100).toFixed(1)}% > ${t.maxErrorRate * 100}%` });
  }
  return out;
}

/** Clamp a measured duration so a clock skew can never store nonsense. */
export function sloDurationMs(startedAtMs: number, nowMs: number): number {
  return Math.min(3_600_000, Math.max(0, Math.round(nowMs - startedAtMs)));
}
