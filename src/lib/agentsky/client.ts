/** @doc Browser client for /api/agent/* — the only way the UI talks to the AgentSky agent. */
import { morningMetaFromMetadata } from "@/lib/ceyo/morningRecord";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { redactSecrets } from "@/lib/secrets";
import { assignAgentVoices, type AgentVoiceSettings, type RecordingOrigin } from "@/lib/audio/agentVoice";
import type { Voice } from "@/lib/audio/voiceSchema";
import { readEventStream } from "./readEventStream";
import { isInternalMessage } from "./internalMessages";
import { newestTimelineIds } from "./botTimeline";
import { insertLiveEvents, orderHistoryEvents } from "./orderEvents";
import { sortSessions } from "./chatOrder";
import { HISTORY_LIMIT, type HistoryCursor, type HistoryOptions } from "./historyPaging";
export { HISTORY_FIRST_PAGE, HISTORY_LIMIT, type HistoryCursor, type HistoryOptions } from "./historyPaging";
import { readSetting } from "@/pages/ceyo/settingsStorage";
import { track, trackOnce } from "@/lib/observability/client";
import { OBS_EVENTS } from "@/lib/observability/events";
import { botWelcomeText, deterministicWelcomeId, groupWelcomeText, welcomeLanguage } from "./welcomeMessages";
import { fetchWithTimeout, withTimeout } from "@/lib/chat/chatStability";
import { expectedSavedReplyIds, headerTimeoutSignal, isSavedReplyRow, nextWatchFailure, replyStartDecision } from "./liveReply";

export type AgentColor = "aurora" | "ocean" | "ember" | "mint" | "sun" | "rose" | "mono";

export type AgentInfo = {
  id: string;
  name: string;
  description: string;
  color: AgentColor;
  prompt: string;
  isDefault: boolean;
  isTemplate?: boolean;
  mediaOnly?: boolean;
  createdAt: string;
  voiceSettings?: AgentVoiceSettings;
  look?: { shape: string; hex: string };
};

export type MediaModelInfo = {
  id: string;
  kind: "image" | "video";
  label: string;
  tier: "free" | "pro";
  locked: boolean;
};

export type SessionInfo = {
  id: string;
  agentId: string;
  groupId?: string;
  title: string;
  status: string;
  createdAt: string;
  updatedAt?: string;
};

export type AgentRequest = {
  id: string;
  session_id: string;
  kind: "question" | "approval" | "connect_app";
  subject: string | null;
  question: string;
  options: { id: string; label: string; description?: string }[];
  allow_free_text: boolean;
};

export class AgentApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const db = supabase as any;
const COLORS: AgentColor[] = ["aurora", "ocean", "ember", "mint", "sun", "rose", "mono"];

let uidInFlight: Promise<string> | null = null;
function uid(): Promise<string> {
  // Bootstrap, sessions, groups and history all ask for the user at once on
  // open; share one getSession instead of racing several (a refresh, when
  // due, then also happens once). Only the in-flight call is shared — the
  // next call re-reads, so sign-out/account switch is never masked.
  uidInFlight ??= (async () => {
    const { data } = await supabase.auth.getSession();
    const id = data.session?.user.id;
    if (!id) throw new AgentApiError(401, "unauthorized", "Sign in required");
    return id;
  })().finally(() => { uidInFlight = null; });
  return uidInFlight;
}

function fail(error: any): never {
  throw new AgentApiError(500, error?.code || "error", error?.message || "Request failed");
}
function toAgent(b: any, primary: string | null): AgentInfo {
  const color = COLORS.includes(b.look?.color) ? b.look.color : "aurora";
  return { id: b.id, name: b.name, description: b.description || "", color, prompt: b.instructions || "", isDefault: b.id === primary, createdAt: b.created_at, voiceSettings: b.look?.voiceSettings, look: b.look?.shape ? { shape: b.look.shape, hex: b.look.hex } : undefined };
}
const toSession = (c: any): SessionInfo => ({ id: c.id, agentId: c.bot_id || "", groupId: c.group_id || undefined, title: c.title || "Ceyo", status: running.has(c.id) ? "running" : "idle", createdAt: c.created_at, updatedAt: c.updated_at || c.created_at });

/* Live replies: one in-flight request per conversation, with buffered events for late subscribers. */
type Live = { ctl: AbortController; events: RawEvent[]; subs: Set<(e: RawEvent) => void> };
const running = new Map<string, Live>();

/** The server keeps working after the connection drops (app closed, phone locked):
 *  wait for the saved answer instead of reporting a failure. */
/** After a dropped stream, how long to wait for the server's saved reply
 *  before surfacing an error and clearing the typing indicator. Bounded:
 *  the old ~13-minute wait left "typing…" stuck long after the reply died. */
export const SAVED_REPLY_WAIT_MS = 120_000;
async function waitForSavedReply(sessionId: string, signal: AbortSignal, triggerMessageId?: string, startedAtMs = Date.now()): Promise<boolean> {
  const deadline = Date.now() + SAVED_REPLY_WAIT_MS;
  for (let i = 0; Date.now() < deadline && !signal.aborted; i++) {
    await new Promise((r) => setTimeout(r, i < 10 ? 2000 : 4000));
    // Bound to THIS trigger's deterministic reply row when known: any new
    // assistant row (background result, team update) used to end the wait
    // early. No created_at floor either — the reply row is created as an
    // empty placeholder when the turn starts, so a long reply's saved row
    // is older than the drop and a time filter hid it for the full wait.
    // Without a trigger, only rows created since this run started count.
    const query = triggerMessageId
      ? db.from("messages").select("id,content,metadata").in("id", expectedSavedReplyIds(sessionId, triggerMessageId))
      : db.from("messages").select("id,content,metadata").eq("conversation_id", sessionId).eq("role", "assistant").gt("created_at", new Date(startedAtMs - 5000).toISOString()).order("created_at", { ascending: false }).limit(10);
    const { data } = await withTimeout<any>(query, 10_000, "saved-reply check timed out").catch(() => ({ data: null }));
    if ((data ?? []).some((row: any) => isSavedReplyRow(row, sessionId, triggerMessageId))) return true;
  }
  return false;
}

const newLive = (): Live => ({ ctl: new AbortController(), events: [], subs: new Set() });
/** Every live append re-sorts the buffer (orderHistoryEvents via
 *  insertLiveEvents): an older-stamped event arriving late — embedded
 *  transcript copy, steering message, replayed saved reply — must land in
 *  chronological position for late subscribers, not below newer bubbles.
 *  Subscribers still get the single event; the session hook re-sorts its
 *  own list on insert the same way. */
const appendLive = (live: Live, e: RawEvent) => { live.events = insertLiveEvents(live.events, [e]); live.subs.forEach((f) => f(e)); };
/** A saved reply older than this without a server heartbeat was cut off. */
const STALE_REPLY_MS = 45000;
const isFreshProgress = (meta: any) => meta?.in_progress === true && Date.now() - Date.parse(String(meta?.heartbeat || 0)) < STALE_REPLY_MS;

/** Follows a reply the server is still writing (after a reload or reopening the app). */
function watchSavedReply(sessionId: string, messageId: string) {
  // Never displace a reply that is already writing in this chat.
  const existing = running.get(sessionId);
  if (existing && !existing.ctl.signal.aborted) return;
  const live = newLive();
  running.set(sessionId, live);
  const pushed = new Set<string>();
  const push = (e: RawEvent) => appendLive(live, e);
  void (async () => {
    let stale = false;
    let failures = 0;
    while (!live.ctl.signal.aborted) {
      // Every poll is timeout-bounded and consecutive failures are capped:
      // one hung read used to hold the running slot (and every queued
      // message behind it) forever. Giving up only ends the watch — the
      // history reload shows whatever the server saved, and queued
      // messages still drain below.
      const res = await withTimeout<any>(db.from("messages").select("metadata").eq("id", messageId).maybeSingle(), 10_000, "saved-reply watch timed out").catch(() => null);
      if (!res || res.error) {
        const next = nextWatchFailure(failures);
        failures = next.failures;
        if (next.giveUp) break;
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }
      failures = 0;
      const data = res.data;
      const meta = (data as any)?.metadata;
      for (const e of (Array.isArray(meta?.transcript) ? meta.transcript : []) as RawEvent[]) {
        if (e?.id && !pushed.has(e.id)) { pushed.add(e.id); push(e); }
      }
      if (!data || meta?.in_progress !== true) break;
      if (!isFreshProgress(meta)) { stale = true; break; }
      await new Promise((r) => setTimeout(r, Math.min(4000, 1500 + pushed.size * 25)));
    }
    if (running.get(sessionId) === live) running.delete(sessionId);
    if (stale && (await withTimeout(reclaimStaleReply(sessionId, messageId, [...pushed].length ? live.events.filter((e) => e.type !== "session.status_running") : []), 20_000, "stale-reply reclaim timed out").catch(() => false))) {
      push({ id: crypto.randomUUID(), type: "session.status_idle", stop_reason: { type: "end_turn" } });
      const claim = newLive();
      running.set(sessionId, claim);
      void startReply(sessionId, claim, undefined, true).catch(() => {});
      return;
    }
    if (stale) push({ id: messageId + "-cut", type: "agent.message", parts: [{ type: "text", text: "The reply was interrupted. Send your message again and I'll continue.", stream_id: messageId + "-cut" }] });
    push({ id: crypto.randomUUID(), type: "session.status_idle", stop_reason: { type: stale ? "interrupted" : "end_turn" } });
    // Messages queued behind the watched reply must not strand when it ends.
    if (!live.ctl.signal.aborted && !running.has(sessionId)) {
      const queuedId = await oldestQueued(sessionId).catch(() => undefined);
      if (queuedId && !running.has(sessionId)) void startReply(sessionId, undefined, queuedId).catch(() => {});
    }
  })();
}

const conversationIdOf = (m: any): string => String(m?.conversation_id || "");
function resumeKey(messageId: string) { return "ceyo-resumed:" + messageId; }

/** A reply cut off by a stopped worker is picked up once, automatically: the dead row is closed and a fresh reply starts from the saved chat. */
const AUTO_RESUME_MAX_AGE_MS = 10 * 60000;
async function reclaimStaleReply(sessionId: string, messageId: string, transcript: RawEvent[], createdAt?: string): Promise<boolean> {
  if (createdAt && Date.now() - Date.parse(createdAt) > AUTO_RESUME_MAX_AGE_MS) return false;
  try { if (sessionStorage.getItem(resumeKey(messageId)) === "1") return false; sessionStorage.setItem(resumeKey(messageId), "1"); } catch { /* storage unavailable: try anyway, the update below is the real guard */ }
  // Only one tab/device wins this update; the others see the closed row.
  const { data, error } = await db.from("messages").update({ metadata: { incomplete: true, interrupted: true, transcript } as never }).eq("id", messageId).contains("metadata", { in_progress: true }).select("id");
  if (error || !data?.length) return false;
  const { data: recent } = await db.from("messages").select("id,role,metadata").eq("conversation_id", sessionId).neq("id", messageId).order("created_at", { ascending: false }).limit(6);
  const rows = (recent ?? []) as { id: string; role: string; metadata: any }[];
  // Resume after the user's message, or after earlier cut-off attempts at it (at most 3 in a row).
  const lastUser = rows.findIndex((r) => r.role === "user");
  if (lastUser < 0) return false;
  const attempts = rows.slice(0, lastUser);
  return attempts.length < 3 && attempts.every((r) => r.role === "assistant" && r.metadata?.interrupted === true);
}

/** Oldest message still queued behind a finished/dead run, if any. */
async function oldestQueued(sessionId: string): Promise<string | undefined> {
  const [{ data }, { data: replies }] = await Promise.all([
    withTimeout<any>(db.from("messages").select("id,metadata").eq("conversation_id", sessionId).eq("role", "user").contains("metadata", { queued: true }).order("created_at").limit(20), 10_000, "queued check timed out"),
    withTimeout<any>(db.from("messages").select("metadata").eq("conversation_id", sessionId).eq("role", "assistant").order("created_at", { ascending: false }).limit(100), 10_000, "queued check timed out"),
  ]);
  // Consumed/answered queued rows are stale flags: never replay them.
  const answered = new Set((replies ?? []).map((r: any) => r.metadata?.reply_to).filter(Boolean));
  for (const m of data ?? []) {
    if (m.metadata?.deleted_at) continue;
    if (answered.has(m.id)) {
      void db.from("messages").update({ metadata: { ...m.metadata, queued: false, consumed_stale: true } }).eq("id", m.id).contains("metadata", { queued: true });
      continue;
    }
    return m.id;
  }
  return undefined;
}

/** Mark a trigger queued behind the reply already writing, so that run's
 *  steering poll / queue loop (or the client drain after it) answers it in
 *  its own turn instead of it being lost. */
async function markMessageQueued(messageId: string): Promise<void> {
  const { data } = await withTimeout<any>(db.from("messages").select("metadata").eq("id", messageId).maybeSingle(), 10_000, "queue mark timed out");
  const meta = (data?.metadata && typeof data.metadata === "object" ? data.metadata : {}) as Record<string, unknown>;
  if (!data || meta.queued === true || meta.deleted_at) return;
  await withTimeout<any>(db.from("messages").update({ metadata: { ...meta, queued: true } }).eq("id", messageId), 10_000, "queue mark timed out");
}

async function startReply(sessionId: string, claimed?: Live, triggerMessageId?: string, retry = false) {
  const live: Live = claimed ?? newLive();
  const startedAtMs = Date.now();
  // A reply already writing is NEVER aborted by a new start (the old code
  // aborted whatever live was in the slot): this trigger queues behind it
  // and is answered in its own turn. Only an empty slot, our own claim, or
  // a run the user explicitly stopped (aborted) may be replaced.
  for (;;) {
    const existing = running.get(sessionId);
    if (replyStartDecision(existing ? { aborted: existing.ctl.signal.aborted } : null, existing === live) === "start") {
      running.set(sessionId, live);
      break;
    }
    if (!triggerMessageId) return; // resume/retry joins the running reply
    await markMessageQueued(triggerMessageId).catch(() => {});
    if (running.get(sessionId) === existing && !existing!.ctl.signal.aborted) return;
    // The running reply ended while we queued: loop and claim the slot.
  }
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    if (running.get(sessionId) === live) running.delete(sessionId);
    throw new AgentApiError(401, "unauthorized", "Sign in required");
  }
  let failed = false;
  let sawTerminal = false;
  const push = (e: RawEvent) => { if (e.type === "session.error") failed = true; if (e.type === "session.status_idle" || e.type === "session.error") sawTerminal = true; appendLive(live, e); };
  void (async () => {
    // Headers must arrive promptly; the stream itself is guarded by
    // readEventStream's stall watchdog (server pings every 15s). The
    // header timeout aborts only this fetch, never the live run: the
    // saved-reply wait and queued drain below must survive it.
    const header = headerTimeoutSignal(live.ctl.signal, 30_000);
    try {
      const res = await fetch("/api/ceyo-chat", {
        method: "POST",
        signal: header.signal,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ conversationId: sessionId, ...(triggerMessageId ? { messageId: triggerMessageId } : {}), ...(retry ? { retry: true } : {}), timeZone: (() => { try { return readSetting("ceyo_timezone") || Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return undefined; } })() }),
      }).finally(() => header.done());
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        // A non-200 means no run ever started (a live run is always a 200
        // SSE stream): fail at once instead of waiting 120s for a saved
        // reply that cannot exist, then showing the generic error.
        const httpError = new Error(typeof body?.error === "string" ? body.error : `Reply failed (${res.status})`) as Error & { httpStatus?: number };
        httpError.httpStatus = res.status;
        throw httpError;
      }
      if (!res.body) throw new Error("The agent returned no response stream.");
      await readEventStream(res.body, (e) => { push(e); });
    } catch (e: any) {
      if (live.ctl.signal.aborted && !header.timedOut()) push({ id: crypto.randomUUID(), type: "session.status_idle", stop_reason: { type: "interrupted" } });
      else if (typeof e?.httpStatus === "number") push({ id: crypto.randomUUID(), type: "session.error", message: String(e.message || "Something went wrong. Please send it again.") } as RawEvent);
      else if (await (async () => { push({ id: crypto.randomUUID(), type: "session.reconnecting" }); return waitForSavedReply(sessionId, live.ctl.signal, triggerMessageId, startedAtMs); })()) push({ id: crypto.randomUUID(), type: "session.status_idle", stop_reason: { type: "end_turn" } });
      else push({ id: crypto.randomUUID(), type: "session.error", message: /^(fetch failed|failed to fetch|network|load failed)/i.test(String(e?.message)) ? "The connection dropped for a moment. Send it again and I'll pick up where I left off." : "Something went wrong. Please send it again." } as RawEvent);
    } finally {
      header.dispose();
      // Completion/timeout/error must ALWAYS clear the typing indicator:
      // if the stream simply ended (server closed without an idle event),
      // synthesize the terminal event the UI is waiting for.
      if (!sawTerminal) push({ id: crypto.randomUUID(), type: "session.status_idle", stop_reason: { type: live.ctl.signal.aborted ? "interrupted" : "end_turn" } });
      if (running.get(sessionId) === live) running.delete(sessionId);
    }
    // A message sent in the last moment of a run may have missed it: answer it now.
    if (!live.ctl.signal.aborted && !running.has(sessionId)) {
      // Only a message still marked queued (sent mid-run, missed by the
      // steering poll) starts another turn, bound to its own id — even
      // when this turn failed, and even when a reply row sits after it.
      // Any other trailing user message already had its claimed turn —
      // restarting for it replayed older tasks.
      const queuedId = await oldestQueued(sessionId).catch(() => undefined);
      if (queuedId && !running.has(sessionId)) void startReply(sessionId, undefined, queuedId).catch(() => {});
    }
  })();
}

const sendsInFlight = new Map<string, Promise<RawEvent>>();
function addUserMessage(sessionId: string, text: string, images: string[] = [], messageId: string = crypto.randomUUID(), origin: RecordingOrigin = {}, internal = false): Promise<RawEvent> {
  // Double-tap / retry with the same client id joins the same send instead
  // of inserting a second copy.
  const existing = sendsInFlight.get(messageId);
  if (existing) return existing;
  const work = addUserMessageOnce(sessionId, text, images, messageId, origin, internal)
    .finally(() => { if (sendsInFlight.get(messageId) === work) sendsInFlight.delete(messageId); });
  sendsInFlight.set(messageId, work);
  return work;
}

async function addUserMessageOnce(sessionId: string, text: string, images: string[] = [], messageId: string = crypto.randomUUID(), origin: RecordingOrigin = {}, internal = false) {
  // Claim the reply slot synchronously: two quick sends must not both start (and abort) a reply.
  const live = running.get(sessionId);
  const claimed = live ? null : newLive();
  if (claimed) running.set(sessionId, claimed);
  let data: { id: string; created_at: string };
  let safeText = text;
  const sendStartedAt = Date.now();
  try {
    const user = await uid();
    // Secrets must never be persisted: strip passwords, keys, OTPs and card
    // numbers from the message before it reaches Supabase (and the model).
    const scanned = redactSecrets(text);
    safeText = scanned.text;
    if (scanned.redacted) {
      try {
        toast.warning(
          "That message looked like it contained a password, code or card number, so the secret part was removed before saving. Never share secrets in chat — use the Vault for sign-ins instead.",
          { id: "secret-redacted" },
        );
      } catch {
        /* ignore */
      }
    }
    const res = await withTimeout<any>(db.from("messages").insert({ id: messageId, conversation_id: sessionId, user_id: user, role: "user", content: safeText, metadata: { images, ...origin, ...(internal ? { internal: true } : {}), ...(live ? { queued: true } : {}), ...(scanned.redacted ? { secret_redacted: true } : {}) } }).select("id, created_at").single(), 20_000, "Sending timed out. Check your connection and tap retry — your message is kept here.");
    if (res.error) {
      // Idempotent retry: the first attempt actually landed (its response
      // was lost), so the same client id is already saved. Reuse that row
      // instead of failing or duplicating the message/task.
      if (res.error.code === "23505" || /duplicate key/i.test(res.error.message || "")) {
        const { data: saved } = await db.from("messages").select("id, created_at").eq("id", messageId).eq("user_id", user).maybeSingle();
        if (!saved) fail(res.error);
        data = saved;
      } else fail(res.error);
    } else data = res.data;
    if (!internal) trackOnce(OBS_EVENTS.firstTask, user);
  } catch (error) {
    if (claimed && running.get(sessionId) === claimed) running.delete(sessionId);
    // SLO: a failed send is measured (fail-soft; no content stored).
    void (async () => { try { const user = await uid(); await (db as any).from("slo_events").insert({ user_id: user, event: "send_failed", duration_ms: Math.min(3_600_000, Date.now() - sendStartedAt), ok: false, meta: {} }); } catch { /* metrics never break sending */ } })();
    throw error;
  }
  const e: RawEvent = { id: data.id, type: "user.message", internal, ...origin, at: data.created_at, content: [{ type: "text", text: safeText }, ...images.map((url) => ({ type: "image", source: { type: "url", url } }))] };
  if (live) {
    // The bot is still working: metadata.queued marks this message for the
    // running reply's steering poll, which folds it into the work in
    // progress and consumes it (queued:false) so it is not answered twice.
    // If it lands after the run's last poll it stays queued and the server
    // queue loop answers it as its own turn instead.
    appendLive(live, e);
    return e;
  }
  await startReply(sessionId, claimed!, messageId);
  return e;
}

/* Background jobs: check unfinished ones and tell open chats when a result lands. */
const changeSubs = new Set<(sessionId: string) => void>();
let jobTimer: ReturnType<typeof setTimeout> | undefined;
let jobPollIdleStreak = 0;
const deliveredJobs = new Set<string>();
export function onSessionChanged(fn: (sessionId: string) => void) {
  changeSubs.add(fn);
  if (!jobTimer && typeof window !== "undefined") {
    void checkBackgroundJobs();
    // Adaptive: 10s while jobs are active, backing off to 60s when idle
    // (checkBackgroundJobs reports activity via jobPollIdleStreak).
    const tick = () => { if (!changeSubs.size) { jobTimer = undefined; return; } jobTimer = setTimeout(() => { void checkBackgroundJobs().finally(tick); }, Math.min(60_000, 10_000 * 2 ** Math.min(3, jobPollIdleStreak))); };
    tick();
  }
  return () => {
    changeSubs.delete(fn);
    if (!changeSubs.size && jobTimer) { clearTimeout(jobTimer); jobTimer = undefined; }
  };
}
let polling = false;
async function checkBackgroundJobs() {
  if (polling || !changeSubs.size || document.visibilityState !== "visible") return;
  polling = true;
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    const pollUser = data.session?.user?.id; const { data: rows } = pollUser ? await db.from("agent_jobs").select("id,status,conversation_id").eq("user_id", pollUser).order("created_at", { ascending: false }).limit(20) : { data: [] };
    jobPollIdleStreak = (rows ?? []).some((r: any) => !["completed", "failed", "cancelled"].includes(r.status)) ? 0 : jobPollIdleStreak + 1;
    for (const r of rows ?? []) {
      if (deliveredJobs.has(r.id)) continue;
      if (["completed", "failed", "cancelled"].includes(r.status)) {
        deliveredJobs.add(r.id);
        changeSubs.forEach((f) => f(r.conversation_id));
        continue;
      }
      const res = await fetchWithTimeout("/api/ceyo-task", { timeoutMs: 15_000, method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ jobId: r.id }) });
      if (!res.ok) continue;
      const j = await res.json().catch(() => ({}));
      if (j?.done && j.conversationId) { deliveredJobs.add(r.id); changeSubs.forEach((f) => f(j.conversationId)); }
    }
    await checkPhoneCalls(token);
  } catch { /* try again next tick */ } finally { polling = false; }
}

/* Phone calls: active outbound calls are checked every tick, incoming calls on agent numbers every minute. */
let lastInboundSync = 0;
async function checkPhoneCalls(token: string) {
  const [{ data: active }, { data: lines }] = await Promise.all([
    db.from("phone_calls").select("id").in("status", ["dialing", "in_progress"]).limit(1),
    db.from("phone_numbers").select("id").limit(1),
  ]);
  const inboundDue = Boolean(lines?.length) && Date.now() - lastInboundSync > 60_000;
  if (!active?.length && !inboundDue) return;
  if (inboundDue) lastInboundSync = Date.now();
  const res = await fetchWithTimeout("/api/phone", { timeoutMs: 15_000, method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ action: "sync" }) });
  if (!res.ok) return;
  const j = await res.json().catch(() => ({}));
  for (const id of (j?.changed ?? []) as string[]) changeSubs.forEach((f) => f(id));
}

const agentInput = (a: { name: string; description: string; prompt: string; color: AgentColor; voiceSettings?: AgentVoiceSettings; look?: { shape: string; hex: string } }) => ({ name: a.name, description: a.description, instructions: a.prompt, look: { color: a.color, ...(a.look ? { shape: a.look.shape, hex: a.look.hex } : {}), ...(a.voiceSettings ? { voiceSettings: a.voiceSettings } : {}) } });


/** Post the one-time welcome for a new bot/group. Deterministic ids +
 * ignoreDuplicates make retries safe; failures never block creation. */
async function postWelcome(opts: { conversationId: string; user: string; botId: string; seed: string; text: string }) {
  try {
    await db.from("messages").upsert(
      { id: deterministicWelcomeId(opts.seed), conversation_id: opts.conversationId, user_id: opts.user, bot_id: opts.botId, role: "assistant", content: opts.text, metadata: { welcome: true } },
      { onConflict: "id", ignoreDuplicates: true },
    );
  } catch { /* welcome is best-effort, creation already succeeded */ }
}
function welcomeLang() {
  try { return welcomeLanguage(readSetting("ceyo_language"), navigator.language); } catch { return "en" as const; }
}

async function sendBotWelcome(user: string, agent: AgentInfo, description?: string) {
  try {
    const { data: thread, error } = await db.rpc("open_bot_thread", { p_bot: agent.id });
    if (error || !thread?.id) return;
    await postWelcome({ conversationId: thread.id, user, botId: agent.id, seed: `bot-welcome:${agent.id}`, text: botWelcomeText(agent.name, welcomeLang(), description) });
  } catch { /* best-effort */ }
}

export const agentApi = {
  ensureVoiceAssignments: async (voices: Voice[]) => {
    const user = await uid();
    const { data: bots, error } = await db.from("bots").select("id,look").eq("owner_id", user).order("created_at").limit(200);
    if (error) fail(error);
    const existing: Record<string, string> = {};
    for (const bot of bots || []) {
      const settings = bot.look?.voiceSettings;
      const saved = settings?.autoVoiceId || (voices.some((v) => v.id === settings?.voice) ? settings.voice : "");
      if (saved) existing[bot.id] = saved;
    }
    // New auto-assignments come only from the en/ar native pool: the
    // catalogue now spans every product language, and a persisted voice
    // identity must never be a random other-language voice. Existing
    // assignments are kept exactly as stored.
    const pool = voices.filter((v) => v.language === "en" || v.language === "ar");
    const assignments = assignAgentVoices(pool.length ? pool : voices, (bots || []).map((b: any) => b.id), existing);
    for (const bot of bots || []) {
      if (existing[bot.id] || !assignments[bot.id]) continue;
      const { error: saveError } = await db.from("bots").update({ look: { ...bot.look, voiceSettings: { voice: "Not set", language: "Auto", speed: 1, ...bot.look?.voiceSettings, autoVoiceId: assignments[bot.id] } } }).eq("id", bot.id).eq("owner_id", user);
      if (saveError) fail(saveError);
    }
    return assignments;
  },
  bootstrap: async () => {
    const user = await uid();
    const [{ data: firstBots, error }, { data: prof }] = await Promise.all([
      db.from("bots").select("id,name,description,instructions,look,created_at").eq("owner_id", user).order("created_at").order("id").range(0, 199),
      db.from("profiles").select("primary_bot_id").eq("id", user).maybeSingle(),
    ]);
    if (error) fail(error);
    // Page through every bot: a fixed 200 cap silently dropped bots (the
    // primary included) once an account passed it.
    const bots: any[] = [...(firstBots ?? [])];
    for (let offset = 200; bots.length === offset; offset += 200) {
      const { data: page, error: pageError } = await db.from("bots").select("id,name,description,instructions,look,created_at").eq("owner_id", user).order("created_at").order("id").range(offset, offset + 199);
      if (pageError) fail(pageError);
      bots.push(...(page ?? []));
      if (!page?.length) break;
    }
    const primary = prof?.primary_bot_id ?? null;
    return { agents: (bots ?? []).map((b: any) => toAgent(b, primary)), tier: "free" as const, models: [] as MediaModelInfo[] };
  },
  groups: async () => {
    const user = await uid();
    const { data, error } = await db.from("bot_groups").select("id,name,coordinator_id,category,created_at,bot_group_members(bot_id,position)").eq("owner_id", user).order("created_at").limit(100);
    if (error) fail(error);
    return (data ?? []).filter((g: any) => g.coordinator_id).map((g: any) => ({ id: g.id, name: g.name, coordinatorId: g.coordinator_id, category: g.category, createdAt: g.created_at, memberIds: (g.bot_group_members || []).sort((a: any, b: any) => a.position - b.position).map((m: any) => m.bot_id) }));
  },
  saveGroup: async (g: { id?: string; name: string; coordinatorId: string; memberIds: string[]; category: string }) => {
    const isNew = !g.id || g.id.startsWith("group-");
    const { data, error } = await db.rpc("save_bot_group", { p_name: g.name, p_coordinator: g.coordinatorId, p_members: g.memberIds, p_category: g.category, p_id: g.id?.startsWith("group-") ? null : g.id || null });
    if (error) fail(error);
    if (isNew && data?.id) {
      // Lead/coordinator bot sends the group's one clean welcome.
      try {
        const user = await uid();
        const { data: lead } = await db.from("bots").select("name").eq("id", g.coordinatorId).maybeSingle();
        const conversationId = deterministicWelcomeId(`group-conversation:${data.id}`);
        await db.from("conversations").upsert(
          { id: conversationId, user_id: user, group_id: data.id, bot_id: g.coordinatorId, title: g.name },
          { onConflict: "id", ignoreDuplicates: true },
        );
        await postWelcome({ conversationId, user, botId: g.coordinatorId, seed: `group-welcome:${data.id}`, text: groupWelcomeText(g.name, lead?.name || "Ceyo", welcomeLang()) });
      } catch { /* best-effort */ }
    }
    return { ...g, id: data.id, createdAt: data.created_at };
  },
  deleteGroup: async (groupId: string) => {
    const user = await uid();
    const { error } = await db.from("bot_groups").delete().eq("id", groupId).eq("owner_id", user);
    if (error) fail(error);
    return {};
  },
  createAgent: async (a: { name: string; description: string; prompt: string; color: AgentColor; voiceSettings?: AgentVoiceSettings; look?: { shape: string; hex: string } }) => {
    const user = await uid();
    // Phase 5: atomic guarded creation when the SQL is applied (advisory
    // lock + free-limit count + insert in one transaction). Fail-soft to
    // the checked insert below until then; a limit refusal is final.
    const guarded = await db.rpc("create_bots_guarded", { p_bots: [agentInput(a)] });
    if (!guarded.error && Array.isArray(guarded.data) && guarded.data[0]) {
      const agent = toAgent({ ...guarded.data[0], look: agentInput(a).look, instructions: a.prompt, created_at: new Date().toISOString() }, null);
      await sendBotWelcome(user, agent, a.description);
      track(OBS_EVENTS.botCreated, { source: "guarded" });
      return { agent };
    }
    if (guarded.error && /BOT_LIMIT|free plan/i.test(guarded.error.message)) {
      throw new AgentApiError(400, "bot_limit", "The free plan includes one bot. Subscribe to add more bots.");
    }
    // Free plan includes one bot; paid plans can add more. (The server tools enforce
    // the same rule; this is the direct UI path, which bypasses the agent loop.)
    const [{ getActiveSubscriptionPlan }, { FREE_BOT_LIMIT }] = await Promise.all([import("@/lib/effectivePlan"), import("@/lib/ceyo/usage")]);
    const plan = await getActiveSubscriptionPlan(user);
    if (!plan?.isPaid) {
      const { count, error: countError } = await db.from("bots").select("id", { count: "exact", head: true }).eq("owner_id", user);
      if (countError) fail(countError);
      if ((count ?? 0) >= FREE_BOT_LIMIT) throw new AgentApiError(400, "bot_limit", "The free plan includes one bot. Subscribe to add more bots.");
    }
    const { data, error } = await db.from("bots").insert({ owner_id: user, ...agentInput(a) }).select("*").single();
    if (error) fail(error);
    const agent = toAgent(data, null);
    await sendBotWelcome(user, agent, a.description);
    track(OBS_EVENTS.botCreated, { source: "direct" });
    return { agent };
  },
  updateAgent: async (id: string, a: { name: string; description: string; prompt: string; color: AgentColor; voiceSettings?: AgentVoiceSettings; look?: { shape: string; hex: string } }) => {
    const user = await uid();
    const { data: current, error: readError } = await db.from("bots").select("look").eq("id", id).eq("owner_id", user).single();
    if (readError) fail(readError);
    const input = agentInput(a);
    const { data, error } = await db.from("bots").update({ ...input, look: { ...current.look, ...input.look } }).eq("id", id).eq("owner_id", user).select("*").single();
    if (error) fail(error);
    return { agent: toAgent(data, null) };
  },
  makePrimary: async (id: string) => {
    const user = await uid();
    const { data: bot, error: botError } = await db.from("bots").select("id").eq("id", id).eq("owner_id", user).single();
    if (botError || !bot) fail(botError);
    const { error } = await db.from("profiles").update({ primary_bot_id: id }).eq("id", user);
    if (error) fail(error);
  },
  deleteAgent: async (id: string) => {
    const user = await uid();
    const { error } = await db.from("bots").delete().eq("id", id).eq("owner_id", user);
    if (error) fail(error);
    return {};
  },
  sessions: async (): Promise<{ sessions: SessionInfo[] }> => {
    const user = await uid();
    const { data, error } = await db.from("conversations").select("id,user_id,bot_id,group_id,title,is_hidden,created_at,updated_at,stop_requested_at").eq("user_id", user).eq("is_hidden", false).order("updated_at", { ascending: false }).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(100);
    if (error) fail(error);
    return { sessions: sortSessions<SessionInfo>((data ?? []).map(toSession)) };
  },
  createSession: async (p: { agentId?: string; text: string; images?: string[]; messageId?: string; origin?: RecordingOrigin }) => {
    if (!p.agentId) throw new AgentApiError(400, "bot_required", "Choose your bot first");
    const { session } = await agentApi.openBotThread(p.agentId);
    await addUserMessage(session.id, p.text, p.images, p.messageId, p.origin);
    return { session: { ...session, status: "running" } as SessionInfo };
  },
  openBotThread: async (botId: string) => {
    await uid();
    const { data, error } = await withTimeout<any>(db.rpc("open_bot_thread", { p_bot: botId }), 20_000, "Opening the chat timed out. Check your connection and try again.");
    if (error) fail(error);
    return { session: toSession(data) };
  },
  session: async (id: string) => {
    const { data, error } = await db.from("conversations").select("id,bot_id,title,created_at,updated_at").eq("id", id).single();
    if (error) fail(error);
    return { session: toSession(data) };
  },
  renameSession: async (id: string, title: string) => {
    const user = await uid();
    const { error } = await db.from("conversations").update({ title }).eq("id", id).eq("user_id", user);
    if (error) fail(error);
    return {};
  },
  deleteSession: async (id: string) => {
    const user = await uid();
    const { error } = await db.from("conversations").delete().eq("id", id).eq("user_id", user);
    if (error) fail(error);
    return {};
  },
  setMessagePinned: async (id: string, pinned: boolean) => {
    const user = await uid();
    const { data: current, error: readError } = await db.from("messages").select("metadata").eq("id", id).eq("user_id", user).single();
    if (readError) fail(readError);
    const metadata = { ...(current?.metadata && typeof current.metadata === "object" ? current.metadata : {}), pinned };
    const { data, error } = await db.from("messages").update({ metadata }).eq("id", id).eq("user_id", user).select("id").maybeSingle();
    if (error) fail(error);
    if (!data) throw new AgentApiError(404, "not_found", "Message not found");
    return { pinned };
  },
  events: async (id: string, opts: HistoryOptions = {}) => {
    const user = await uid();
    const limit = Math.max(1, Math.min(HISTORY_LIMIT, opts.limit ?? HISTORY_LIMIT));
    const before = opts.before;
    // A page of `limit` messages spans at most `limit` threads; +50 slack
    // covers empty/internal-only threads (the old fixed 200 for 150).
    const maxTimelineThreads = Math.min(200, limit + 50);
    const timelinePage = (botId: string, offset: number) =>
      db.from("conversations").select("id,bot_id,group_id,created_at").eq("user_id", user).eq("bot_id", botId).order("created_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + 199);
    const channelList = () => db.from("channel_identities").select("conversation_id").eq("user_id", user).limit(500);
    // With a bot hint the timeline scan and channel list start in parallel
    // with the conversation lookup (one round trip saved on open); without
    // one they start together as soon as the row names the bot. The channel
    // list is only fetched when a bot timeline may need it.
    const hint = opts.botIdHint || null;
    const [currentRes, hintChannels, hintThreads] = await Promise.all([
      db.from("conversations").select("id,bot_id,group_id,created_at").eq("id", id).eq("user_id", user).single(),
      hint ? channelList() : Promise.resolve(null),
      hint ? timelinePage(hint, 0) : Promise.resolve(null),
    ]);
    if (currentRes.error) fail(currentRes.error);
    const current = currentRes.data;
    let threadIds = [id];
    if (current.bot_id) {
      const useHint = hint === current.bot_id;
      const [channelsRes, firstPage] = useHint
        ? [hintChannels, hintThreads]
        : await Promise.all([channelList(), timelinePage(current.bot_id, 0)]);
      if (channelsRes?.error) fail(channelsRes.error);
      const channelIds = new Set<string>((channelsRes?.data || []).map((c: any) => c.conversation_id));
      if (!channelIds.has(id)) {
        // Scan the bot's threads newest-first and stop as soon as enough are
        // collected (one 200-row page in practice; the old code fetched 500
        // rows even for a 40-message first page).
        const rows: any[] = [];
        let pageRes: any = firstPage;
        for (let offset = 0; ; offset += 200) {
          if (offset > 0) pageRes = await timelinePage(current.bot_id, offset);
          if (pageRes.error) fail(pageRes.error);
          const page = pageRes.data ?? [];
          rows.push(...page);
          if (page.length < 200) break;
          if (newestTimelineIds(rows, current.bot_id, current.group_id, channelIds, maxTimelineThreads).length >= maxTimelineThreads) break;
        }
        threadIds = newestTimelineIds(rows, current.bot_id, current.group_id, channelIds, maxTimelineThreads);
        // The opened thread must always be in its own history, even when it
        // falls outside the newest-thread window.
        if (!threadIds.includes(id)) threadIds = [...threadIds, id];
      }
    }
    const data: any[] = [];
    const chunks: string[][] = [];
    for (let chunk = 0; chunk < threadIds.length; chunk += 100) chunks.push(threadIds.slice(chunk, chunk + 100));
    // limit+1 rows per chunk: the extra row proves an older page exists
    // (hasMore) without a separate count query.
    const pages = await Promise.all(chunks.map(async (ids) => {
      let query = db.from("messages").select("id,conversation_id,user_id,role,bot_id,content,metadata,created_at").eq("user_id", user).in("conversation_id", ids);
      if (before) query = query.or(`created_at.lt."${before.at}",and(created_at.eq."${before.at}",id.lt."${before.id}")`);
      const { data: page, error } = await query.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(limit + 1);
      if (error) fail(error);
      return page ?? [];
    }));
    const seenRows = new Set<string>();
    for (const page of pages) for (const row of page) if (!seenRows.has(row.id)) { seenRows.add(row.id); data.push(row); }
    data.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
    const hasMore = data.length > limit;
    if (hasMore) data.splice(0, data.length - limit);
    const oldest: HistoryCursor | null = data.length ? { at: data[0].created_at, id: data[0].id } : null;
    const events: RawEvent[] = [];
    let inProgress: string | null = null;
    let resumeClaim: { id: string; transcript: RawEvent[]; createdAt: string } | null = null;
    // An edited/deleted user message must show its current state, not the
    // copy embedded in an old assistant transcript.
    const mutatedUsers = new Set((data || []).filter((m: any) => m.role === "user" && (m.metadata?.edited_at || m.metadata?.deleted_at)).map((m: any) => m.id));
    const embeddedUsers = new Set((data || []).flatMap((m: any) => (m.metadata?.transcript || []).filter((e: RawEvent) => e.type === "user.message" && !mutatedUsers.has(e.id)).map((e: RawEvent) => e.id)));
    for (const m of data ?? []) {
      if (isInternalMessage(m.metadata)) continue;
      if (m.role === "user") {
        if (embeddedUsers.has(m.id)) continue;
        const imgs: string[] = Array.isArray(m.metadata?.images) ? m.metadata.images : [];
        events.push({ id: m.id, type: "user.message", voiceOrigin: m.metadata?.voiceOrigin, recordingId: m.metadata?.recordingId, pinned: m.metadata?.pinned === true, edited: Boolean(m.metadata?.edited_at), deleted: Boolean(m.metadata?.deleted_at), at: m.created_at, content: [{ type: "text", text: m.metadata?.deleted_at ? "" : m.content }, ...imgs.map((url) => ({ type: "image", source: { type: "url", url } }))] });
      } else {
        if (m.metadata?.in_progress === true) {
          const transcript = (Array.isArray(m.metadata.transcript) ? m.metadata.transcript : []) as RawEvent[];
          events.push({ id: m.id + "-run", type: "session.status_running", messageId: m.id, at: m.created_at });
          events.push(...transcript.filter((event) => event.type !== "session.status_running" && !(event.type === "user.message" && mutatedUsers.has(event.id))).map((event) => event.at ? event : { ...event, at: m.created_at }));
          // Only the newest page may watch/resume a reply; an older page is
          // display-only (its in-progress rows are long finished or cut).
          if (!before && isFreshProgress(m.metadata)) { inProgress = m.id; continue; }
          if (!before && m === (data ?? [])[(data ?? []).length - 1] && !running.has(id) && !resumeClaim) { resumeClaim = { id: m.id, transcript, createdAt: m.created_at }; continue; }
          events.push({ id: m.id + "-cut", type: "agent.message", at: m.created_at, parts: [{ type: "text", text: "The reply was interrupted. Send your message again and I'll continue.", stream_id: m.id + "-cut" }] });
          events.push({ id: m.id + "-idle", type: "session.status_idle", at: m.created_at, stop_reason: { type: "interrupted" } });
          continue;
        }
        if (Array.isArray(m.metadata?.transcript)) {
          const transcript = m.metadata.transcript as RawEvent[];
          if (!transcript.some((event) => event.type === "session.status_running")) events.push({ id: m.id + "-run", type: "session.status_running", messageId: m.id, pinned: m.metadata?.pinned === true, at: m.created_at });
          events.push(...transcript.filter((event) => !(event.type === "user.message" && mutatedUsers.has(event.id))).map((event) => ({ ...(event.at ? event : { ...event, at: m.created_at }), ...(event.type === "session.status_running" ? { messageId: m.id, pinned: m.metadata?.pinned === true, at: event.at || m.created_at } : {}) })));
          events.push({ id: m.id + "-idle", type: "session.status_idle", at: m.created_at, stop_reason: { type: "end_turn" } });
          continue;
        }
        const morning = morningMetaFromMetadata(m.metadata) ?? undefined;
        events.push({ id: m.id + "-run", type: "session.status_running", messageId: m.id, pinned: m.metadata?.pinned === true, morning, at: m.created_at });
        for (const e of (m.metadata?.events ?? []) as RawEvent[]) events.push({ ...e, id: m.id + e.id, at: e.at || m.created_at });
        events.push({ id: m.id + "-t", type: "agent.message", at: m.created_at, parts: [{ type: "text", text: m.content, stream_id: m.id }] });
        events.push({ id: m.id + "-idle", type: "session.status_idle", at: m.created_at, stop_reason: { type: "end_turn" } });
      }
    }
    if (inProgress && !running.has(id)) watchSavedReply(id, inProgress);
    if (resumeClaim && !running.has(id)) {
      const stale = resumeClaim;
      const claim = newLive();
      running.set(id, claim);
      void reclaimStaleReply(id, stale.id, stale.transcript, stale.createdAt).then((ok) => {
        if (ok) { void startReply(id, claim, undefined, true).catch(() => {}); return; }
        // Not resumable (too old, already tried, or another device took it): show the notice with the Retry button.
        if (running.get(id) === claim) running.delete(id);
        const cut: RawEvent[] = [{ id: stale.id + "-cut", type: "agent.message", parts: [{ type: "text", text: "The reply was interrupted. Send your message again and I'll continue.", stream_id: stale.id + "-cut" }] }, { id: stale.id + "-idle", type: "session.status_idle", stop_reason: { type: "interrupted" } }];
        cut.forEach((e) => appendLive(claim, e));
      }).catch(() => { if (running.get(id) === claim) running.delete(id); });
    }
    // A message saved just before a reload whose reply never started: start it once.
    const last = [...(data || [])].reverse().find((m: any) => !isInternalMessage(m.metadata));
    if (!before && !inProgress && !running.has(id) && last?.role === "user" && conversationIdOf(last) === id) {
      const age = Date.now() - Date.parse(last.created_at);
      let done = true;
      try { done = sessionStorage.getItem(resumeKey(last.id)) === "1"; if (!done) sessionStorage.setItem(resumeKey(last.id), "1"); } catch { /* storage unavailable: skip */ }
      if (!done && age > 12000 && age < 10 * 60000) { const claim = newLive(); running.set(id, claim); void startReply(id, claim, last.id).catch(() => {}); }
    }
    const live = before ? null : running.get(id);
    const ids = new Set(events.map((event) => event.id));
    return { events: orderHistoryEvents([...events, ...(live?.events || []).filter((event) => !ids.has(event.id))]), status: (live ? "running" : "idle") as "running" | "idle", hasMore, oldest };
  },
  send: (id: string, text: string, images?: string[], messageId?: string, origin?: RecordingOrigin) => addUserMessage(id, text, images, messageId, origin),
  sendInternal: (id: string, text: string) => addUserMessage(id, text, [], crypto.randomUUID(), {}, true),
  interrupt: async (id: string) => {
    // Leaving the chat never stops the reply; only this explicit stop does.
    // The local stream aborts even if the stop flag write hangs or fails.
    try {
      const { error } = await withTimeout<any>(db.from("conversations").update({ stop_requested_at: new Date().toISOString() }).eq("id", id), 10_000, "Stop timed out");
      if (error) throw new Error(error.message || "Could not stop");
    } finally {
      running.get(id)?.ctl.abort();
    }
    return { status: "idle" };
  },
  /** Edit the user's OWN message. The Phase 3 RPC enforces sender+role
   *  server-side; until it is applied we fall back to an owner-scoped update
   *  restricted to role='user' (fail-soft, same as pinning). The new text is
   *  what later turns read as context. */
  editMessage: async (id: string, text: string) => {
    const user = await uid();
    const safe = redactSecrets(text).text;
    const rpc = await withTimeout<any>(db.rpc("edit_own_message", { p_message: id, p_content: safe }), 15_000, "Editing timed out. Try again.").catch((e: any) => ({ error: e }));
    if (!rpc.error) return { text: safe };
    if (!/edit_own_message|PGRST202|42883|function/i.test(`${rpc.error.code || ""} ${rpc.error.message || ""}`)) fail(rpc.error);
    const { data: current, error: readError } = await db.from("messages").select("metadata,role").eq("id", id).eq("user_id", user).single();
    if (readError) fail(readError);
    if (current.role !== "user" || current.metadata?.deleted_at) throw new AgentApiError(403, "not_own_message", "Only your own messages can be edited");
    const metadata = { ...(current.metadata && typeof current.metadata === "object" ? current.metadata : {}), edited_at: new Date().toISOString() };
    const { data, error } = await withTimeout<any>(db.from("messages").update({ content: safe, metadata }).eq("id", id).eq("user_id", user).eq("role", "user").select("id").maybeSingle(), 15_000, "Editing timed out. Try again.");
    if (error) fail(error);
    if (!data) throw new AgentApiError(404, "not_found", "Message not found");
    return { text: safe };
  },
  /** Delete the user's OWN message: content cleared, tombstone kept so the
   *  thread shape (and later context, which skips tombstones) stays honest. */
  deleteMessage: async (id: string) => {
    const user = await uid();
    const rpc = await withTimeout<any>(db.rpc("delete_own_message", { p_message: id }), 15_000, "Deleting timed out. Try again.").catch((e: any) => ({ error: e }));
    if (!rpc.error) return {};
    if (!/delete_own_message|PGRST202|42883|function/i.test(`${rpc.error.code || ""} ${rpc.error.message || ""}`)) fail(rpc.error);
    const { data: current, error: readError } = await db.from("messages").select("metadata,role").eq("id", id).eq("user_id", user).single();
    if (readError) fail(readError);
    if (current.role !== "user") throw new AgentApiError(403, "not_own_message", "Only your own messages can be deleted");
    if (current.metadata?.deleted_at) return {};
    const metadata = { ...(current.metadata && typeof current.metadata === "object" ? current.metadata : {}), deleted_at: new Date().toISOString(), images: [] };
    const { data, error } = await withTimeout<any>(db.from("messages").update({ content: "", metadata }).eq("id", id).eq("user_id", user).eq("role", "user").select("id").maybeSingle(), 15_000, "Deleting timed out. Try again.");
    if (error) fail(error);
    if (!data) throw new AgentApiError(404, "not_found", "Message not found");
    return {};
  },
  /** Safe reply retry: never inserts a new user message and never starts a
   *  second run while one is still alive server-side — it re-attaches to the
   *  in-progress reply, reclaims a stale one, or only then starts fresh. */
  retryReply: async (id: string) => {
    if (running.has(id)) return { status: "running" as const };
    const { data: rows } = await withTimeout<any>(db.from("messages").select("id,role,content,metadata,created_at").eq("conversation_id", id).order("created_at", { ascending: false }).limit(6), 15_000, "Retry check timed out. Try again.");
    const list = (rows ?? []) as any[];
    const inProgress = list.find((m) => m.role === "assistant" && m.metadata?.in_progress === true);
    if (inProgress && isFreshProgress(inProgress.metadata)) { watchSavedReply(id, inProgress.id); return { status: "running" as const }; }
    if (inProgress) {
      const transcript = (Array.isArray(inProgress.metadata.transcript) ? inProgress.metadata.transcript : []) as RawEvent[];
      const claim = newLive();
      running.set(id, claim);
      const ok = await reclaimStaleReply(id, inProgress.id, transcript, inProgress.created_at).catch(() => false);
      if (ok) { void startReply(id, claim, undefined, true).catch(() => {}); return { status: "running" as const }; }
      if (running.get(id) === claim) running.delete(id);
    }
    const last = list.find((m) => m.role === "user" && !isInternalMessage(m.metadata) && !m.metadata?.deleted_at);
    if (!last) return { status: "idle" as const };
    const claim = newLive();
    running.set(id, claim);
    void startReply(id, claim, last.id, true).catch(() => {});
    return { status: "running" as const };
  },
  requests: async (_id: string) => ({ requests: [] as AgentRequest[], sessions: [] as any[] }),
  tasks: async () => ({ tasks: [] as { id: string; agentId: string; title: string | null; attention: string; statusLine: string | null; openRequests: number; helpers: number; lastActivityAt: string }[] }),
  taskSessions: async (_id: string) => ({ sessions: [] as { id: string }[] }),
  media: async (p: { kind: "image" | "video"; prompt: string; aspect?: string; duration?: number; model?: string; idempotencyKey?: string }): Promise<{ runId: string; token: string; model: string; status: string }> => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw new AgentApiError(401, "unauthorized", "Sign in required");
    const response = await fetchWithTimeout("/api/agent/media", { timeoutMs: 30_000, method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` }, body: JSON.stringify(p) });
    const body = await response.json();
    if (!response.ok) throw new AgentApiError(response.status, body.error?.code || "media_failed", body.error?.message || "Media generation failed");
    return body;
  },
};

export async function mediaStatus(runId: string, token: string) {
  const response = await fetchWithTimeout(`/api/public/media-status/${encodeURIComponent(runId)}?t=${encodeURIComponent(token)}`, { timeoutMs: 15_000 });
  const body = await response.json();
  if (!response.ok) throw new AgentApiError(response.status, "media_status_failed", body.error || "Could not check media");
  return body as { status: string; urls: string[]; error?: string };
}

/* ---------------- events ---------------- */

export type RawEvent = {
  internal?: boolean;
  id: string;
  type: string;
  at?: string;
  voiceOrigin?: "recording";
  recordingId?: string;
  morning?: import("@/lib/ceyo/morningRecord").MorningMessageMeta;
  messageId?: string;
  pinned?: boolean;
  /** Local send state for optimistic user messages. */
  delivery?: "sending" | "failed";
  edited?: boolean;
  deleted?: boolean;
  parts?: any[];
  part?: any;
  content?: any[];
  text?: string;
  stop_reason?: { type: string };
};

/** Subscribes to a conversation's live reply; stays open (idle) until aborted. */
export async function openStream(sessionId: string, onEvent: (e: RawEvent) => boolean | void, signal: AbortSignal) {
  await new Promise<void>((resolve) => {
    let attached: Live | null = null;
    const listener = (e: RawEvent) => { onEvent(e); };
    const tick = () => {
      const live = running.get(sessionId) ?? null;
      if (live && live !== attached) {
        attached?.subs.delete(listener);
        attached = live;
        live.events.forEach((e) => onEvent(e));
        live.subs.add(listener);
      }
    };
    tick();
    const t = setInterval(tick, 150);
    signal.addEventListener("abort", () => { clearInterval(t); attached?.subs.delete(listener); resolve(); });
  });
}
