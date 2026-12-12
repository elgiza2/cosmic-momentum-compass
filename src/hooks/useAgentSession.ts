import type { RecordingOrigin } from "@/lib/audio/agentVoice";
/** @doc Live AgentSky session: history + SSE stream, running state, stop, and a send queue
 *  that lets the user type while the agent works (queued messages go out when it finishes).
 *  Phase 3: a failed send stays visible with retry (same client id, so the
 *  retry is idempotent), connection state is surfaced instead of silent
 *  hangs, stream bursts are coalesced per frame, and stop is double-tap safe. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { agentApi, onSessionChanged, openStream, type AgentRequest, type RawEvent } from "@/lib/agentsky/client";
import { readCache, writeCache } from "@/lib/offlineCache";
import { buildTranscript, threadLanguage, type Lang } from "@/lib/agentsky/transcript";
import { createTapGuard, reconnectDelayMs, withTimeout } from "@/lib/chat/chatStability";

export type Queued = { id: string; text: string; images: string[] };
export type ConnectionState = "online" | "offline" | "reconnecting";

const NETWORKISH = /fetch|network|timed out|timeout|connection|offline|load failed/i;

/** Known English operational errors get a clear Arabic line in Arabic chats. */
export function localizeChatError(message: string, lang: Lang): string {
  if (lang !== "ar") return message;
  if (/connection dropped|fetch failed|network|offline/i.test(message)) return "الاتصال وقع لحظة. رسالتك محفوظة — دوس إعادة المحاولة وهكمل من حيث وقفت.";
  if (/timed out|timeout|stalled/i.test(message)) return "الرد أخد وقت طويل والاتصال وقف. رسالتك محفوظة — دوس إعادة المحاولة.";
  if (/something went wrong|couldn't finish|could not/i.test(message)) return "حصلت مشكلة ومقدرتش أكمل الرد ده. رسالتك محفوظة — دوس إعادة المحاولة.";
  return message;
}

export function useAgentSession(sessionId: string | null, lang: Lang) {
  const [events, setEvents] = useState<RawEvent[]>([]);
  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [queue, setQueue] = useState<Queued[]>([]);
  const [requests, setRequests] = useState<AgentRequest[]>([]);
  const [stopping, setStopping] = useState(false);
  const [connection, setConnection] = useState<ConnectionState>(() => (typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "online"));
  const seen = useRef(new Set<string>());
  const generation = useRef(0);
  const historyRequest = useRef(0);
  const sidRef = useRef(sessionId);
  sidRef.current = sessionId;
  const tapGuard = useRef(createTapGuard(700));
  const failedPayloads = useRef(new Map<string, { text: string; images: string[]; origin: RecordingOrigin }>());

  const reload = useCallback(async (sid: string) => {
    const opened = generation.current;
    const request = ++historyRequest.current;
    const r = await withTimeout(agentApi.events(sid), 30_000, "Loading the chat timed out");
    if (sidRef.current !== sid || generation.current !== opened || historyRequest.current !== request) return;
    setConnection((c) => (navigator.onLine === false ? "offline" : "online"));
    setEvents((previous) => {
      const ids = new Set(r.events.map((e) => e.id));
      // A history request can finish before a just-sent message is persisted.
      // Failed sends are retained too: they are the user's words, never dropped.
      const retained = previous.filter((e) => e.type === "user.message" && !ids.has(e.id));
      // While running, never replace the live stream with an older database snapshot.
      // Once idle, the database snapshot is final: previous live events carry different
      // ids than their persisted copies, so keeping them would replay the whole reply.
      const next = r.status === "running" && previous.length ? [...previous, ...r.events.filter((e) => !previous.some((p) => p.id === e.id))] : [...r.events, ...retained];
      seen.current = new Set(next.map((e) => e.id));
      return next;
    });
    setRunning(r.status === "running");
    // Cache complete history, never the last N stream chunks: cutting a reply
    // drops its opening text, cards and message identity on the next mount.
    // v2 also ignores already-truncated entries; writeCache keeps its size cap.
    if (r.status !== "running") writeCache("events:v2:" + sid, r.events);
  }, []);

  const loadRequests = useCallback(async (sid: string) => {
    const opened = generation.current;
    try {
      const r = await agentApi.requests(sid);
      if (sidRef.current === sid && generation.current === opened) setRequests(r.requests);
    } catch {
      /* optional */
    }
  }, []);

  // Browser online/offline: show it, and resume (history catch-up) the moment
  // the network returns instead of waiting for the next poll.
  useEffect(() => {
    const onOnline = () => {
      setConnection("reconnecting");
      const sid = sidRef.current;
      if (sid) void reload(sid).then(() => setConnection("online")).catch(() => setConnection("reconnecting"));
      else setConnection("online");
    };
    const onOffline = () => setConnection("offline");
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => { window.removeEventListener("online", onOnline); window.removeEventListener("offline", onOffline); };
  }, [reload]);

  useEffect(() => {
    generation.current++;
    // Show the last saved conversation instantly, then refresh in the background.
    const cached = sessionId ? readCache<RawEvent[]>("events:v2:" + sessionId) : null;
    const initial = Array.isArray(cached) ? cached.filter((e) => e && typeof e.id === "string") : [];
    setEvents(initial);
    setRunning(false);
    setQueue([]);
    setRequests([]);
    setError(null);
    seen.current = new Set(initial.map((e) => e.id));
    setLoading(false);
    if (!sessionId) return;
    const sid = sessionId;
    const ctl = new AbortController();
    let retry = 0;
    if (!initial.length) setLoading(true);
    reload(sid)
      .catch((e) => {
        if (ctl.signal.aborted) return;
        setError(localizeChatError(e.message, lang));
        if (NETWORKISH.test(e.message || "")) setConnection(navigator.onLine === false ? "offline" : "reconnecting");
      })
      .finally(() => { if (!ctl.signal.aborted) setLoading(false); });
    void loadRequests(sid);

    // Stream bursts (token chunks) coalesce into one state update per frame;
    // a lone event still lands immediately.
    let pending: RawEvent[] = [];
    let frame = 0;
    let lastFlush = 0;
    const flushPending = () => {
      frame = 0;
      lastFlush = Date.now();
      if (!pending.length) return;
      const batch = pending;
      pending = [];
      setEvents((prev) => [...prev, ...batch]);
    };
    const queueEvent = (e: RawEvent) => {
      pending.push(e);
      if (Date.now() - lastFlush >= 16) { flushPending(); return; }
      if (!frame) frame = requestAnimationFrame(flushPending);
    };

    const loop = async () => {
      while (!ctl.signal.aborted) {
        try {
          await openStream(
            sid,
            (e) => {
              if (ctl.signal.aborted || sidRef.current !== sid) return;
              retry = 0;
              if (e.type === "session.reconnecting") { setConnection("reconnecting"); return; }
              if (!e.id || seen.current.has(e.id)) return;
              if (e.type === "session.status_running") setRunning(true);
              if (e.type === "session.error") setError(localizeChatError(typeof (e as any).message === "string" ? (e as any).message : "The agent could not reply. Your message is saved.", lang));
              if (e.type === "session.status_idle" || e.type === "session.error") {
                setRunning(false);
                setStopping(false);
                setConnection(navigator.onLine === false ? "offline" : "online");
                setTimeout(() => {
                  if (ctl.signal.aborted || sidRef.current !== sid) return;
                  void reload(sid).catch(() => {});
                  void loadRequests(sid);
                }, 600);
              }
              seen.current.add(e.id);
              queueEvent(e);
            },
            ctl.signal,
          );
        } catch {
          if (ctl.signal.aborted) return;
        }
        retry++;
        if (navigator.onLine === false) setConnection("offline");
        else if (retry > 1) setConnection("reconnecting");
        await new Promise((r) => setTimeout(r, reconnectDelayMs(retry)));
        if (!ctl.signal.aborted) await reload(sid).catch(() => {});
      }
    };
    void loop();
    return () => {
      generation.current++;
      ctl.abort();
      if (frame) cancelAnimationFrame(frame);
      pending = [];
    };
  }, [sessionId, reload, loadRequests, lang]);

  // A background job finished for this chat: show its result.
  useEffect(() => onSessionChanged((sid) => { if (sid === sidRef.current) void reload(sid).catch(() => {}); }), [reload]);
  useEffect(() => {
    const refresh = () => { const sid = sidRef.current; if (sid) void reload(sid).catch(() => {}); };
    window.addEventListener("ceyo-action-completed", refresh);
    return () => window.removeEventListener("ceyo-action-completed", refresh);
  }, [reload]);

  const sendNow = useCallback(async (text: string, images: string[] = [], origin: RecordingOrigin = {}, existingId?: string) => {
    const sid = sidRef.current;
    if (!sid) return;
    const id = existingId ?? crypto.randomUUID();
    const optimistic: RawEvent = {
      id, type: "user.message", ...origin, at: new Date().toISOString(), delivery: "sending",
      content: [{ type: "text", text }, ...images.map((url) => ({ type: "image", source: { type: "url", url } }))],
    };
    if (!existingId) {
      seen.current.add(id);
      setEvents((previous) => [...previous, optimistic]);
    } else {
      setEvents((previous) => previous.map((e) => (e.id === id ? optimistic : e)));
    }
    setError(null);
    setRunning(true);
    try {
      const saved = await agentApi.send(sid, text, images, id, origin);
      failedPayloads.current.delete(id);
      if (sidRef.current !== sid) return;
      seen.current.delete(id);
      seen.current.add(saved.id);
      setEvents((previous) => previous.flatMap((event) => {
        if (event.id === id) return [{ ...saved, id, delivery: undefined }];
        if (event.id === saved.id) return [];
        return [event];
      }));
    } catch (e: any) {
      // The message stays on screen, marked failed, with its payload kept for
      // an idempotent retry (same client id — no duplicate if it did land).
      failedPayloads.current.set(id, { text, images, origin });
      if (sidRef.current !== sid) return;
      setEvents((previous) => previous.map((event) => (event.id === id ? { ...event, delivery: "failed" as const } : event)));
      setRunning(false);
      setError(localizeChatError(e.message || "Could not send", lang));
      if (NETWORKISH.test(e.message || "")) setConnection(navigator.onLine === false ? "offline" : "reconnecting");
    }
  }, [lang]);

  /** While running, messages wait in the queue and go out automatically when the agent finishes. */
  const send = useCallback(
    (text: string, images: string[] = [], origin: RecordingOrigin = {}) => {
      // Messages sent while the bot works go straight in and steer the same run.
      void sendNow(text, images, origin);
    },
    [sendNow],
  );

  /** Retry a failed send with its original client id (idempotent). */
  const retrySend = useCallback((id: string) => {
    const payload = failedPayloads.current.get(id);
    if (!payload) return;
    const release = tapGuard.current.claimAsync(`retry:${id}`);
    if (!release) return;
    void sendNow(payload.text, payload.images, payload.origin, id).finally(release);
  }, [sendNow]);

  const discardFailed = useCallback((id: string) => {
    failedPayloads.current.delete(id);
    seen.current.delete(id);
    setEvents((previous) => previous.filter((e) => e.id !== id));
  }, []);

  useEffect(() => {
    if (running || stopping || !queue.length) return;
    const [next, ...rest] = queue;
    setQueue(rest);
    void sendNow(next.text, next.images);
  }, [running, stopping, queue, sendNow]);

  const stop = useCallback(async () => {
    const sid = sidRef.current;
    if (!sid) return;
    const release = tapGuard.current.claimAsync(`stop:${sid}`);
    if (!release) return;
    setStopping(true);
    try {
      await agentApi.interrupt(sid);
    } catch (e: any) {
      setError(localizeChatError(e.message || "Could not stop", lang));
    } finally {
      release();
    }
    // the idle event clears running; fall back if it never arrives
    setTimeout(() => {
      setStopping(false);
      setRunning(false);
    }, 8000);
  }, [lang]);

  const unqueue = (id: string) => setQueue((q) => q.filter((x) => x.id !== id));

  const sendInternal = useCallback(async (text: string) => {
    const sid = sidRef.current;
    if (!sid) return;
    setError(null);
    setRunning(true);
    try { await agentApi.sendInternal(sid, text); }
    catch (e) {
      if (sidRef.current !== sid) return;
      setRunning(false);
      setError(localizeChatError(e instanceof Error ? e.message : "Could not continue the task", lang));
    }
  }, [lang]);

  /** Safe retry of the reply itself: no new user message, no duplicate run. */
  const retryReply = useCallback(async () => {
    const sid = sidRef.current;
    if (!sid) return;
    const release = tapGuard.current.claimAsync(`retry-reply:${sid}`);
    if (!release) return;
    setError(null);
    setRunning(true);
    try {
      const r = await agentApi.retryReply(sid);
      if (r.status === "idle") { setRunning(false); void reload(sid).catch(() => {}); }
    } catch (e) {
      setRunning(false);
      setError(localizeChatError(e instanceof Error ? e.message : "Could not retry", lang));
    } finally {
      release();
    }
  }, [lang, reload]);

  /** Edit/delete the user's own message, optimistic with rollback on failure. */
  const editMessage = useCallback(async (id: string, text: string) => {
    const release = tapGuard.current.claimAsync(`edit:${id}`);
    if (!release) return;
    const before = events;
    setEvents((previous) => previous.map((e) => (e.id === id && e.type === "user.message"
      ? { ...e, edited: true, content: [{ type: "text", text }, ...(e.content || []).filter((c: any) => c.type === "image")] }
      : e)));
    try {
      await agentApi.editMessage(id, text);
    } catch (e) {
      setEvents(before);
      setError(localizeChatError(e instanceof Error ? e.message : "Could not edit", lang));
      throw e;
    } finally {
      release();
    }
  }, [events, lang]);

  const deleteMessage = useCallback(async (id: string) => {
    const release = tapGuard.current.claimAsync(`delete:${id}`);
    if (!release) return;
    const before = events;
    setEvents((previous) => previous.map((e) => (e.id === id && e.type === "user.message"
      ? { ...e, deleted: true, content: [{ type: "text", text: "" }] }
      : e)));
    try {
      await agentApi.deleteMessage(id);
    } catch (e) {
      setEvents(before);
      setError(localizeChatError(e instanceof Error ? e.message : "Could not delete", lang));
      throw e;
    } finally {
      release();
    }
  }, [events, lang]);

  const turns = useMemo(() => buildTranscript(events, threadLanguage(events, lang), running), [events, lang, running]);

  return { turns, running, loading, error, queue, unqueue, send, sendInternal, stop, stopping, requests, setRequests, connection, retrySend, discardFailed, retryReply, editMessage, deleteMessage };
}
