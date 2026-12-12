import { sloDurationMs, type SloEvent } from "./slo";

/**
 * Fail-soft SLO recorder: one small insert into public.slo_events (phase-7
 * SQL). Before the SQL is applied — or if the DB is slow/down — the insert
 * fails quietly and the user path is never delayed or broken by metrics.
 * No message content, no secrets: event name, duration, ok, coarse meta only.
 */
export function recordSlo(
  db: { from: (table: string) => any },
  input: { userId?: string | null; event: SloEvent; startedAtMs: number; ok: boolean; meta?: Record<string, string | number | boolean> },
): void {
  try {
    const row = {
      user_id: input.userId || null,
      event: input.event,
      duration_ms: sloDurationMs(input.startedAtMs, Date.now()),
      ok: input.ok,
      meta: input.meta || {},
    };
    void Promise.resolve(db.from("slo_events").insert(row)).then(
      (res: any) => { if (res?.error) console.warn("[slo] record skipped:", String(res.error.message || res.error).slice(0, 160)); },
      () => undefined,
    );
  } catch {
    /* metrics must never break the product */
  }
}
