/**
 * @doc Live voice call over LiveKit (rooms + LiveKit Agents), Phase 4.
 * The client sends only ids; the server verifies ownership, resolves the
 * bot's persona/voice, and mints a short-lived token with the agent
 * dispatch embedded. The browser joins the room, publishes the mic, and
 * plays the agent's audio track through an AnalyserNode (drives the
 * FloatingVoice ring). Every spoken turn is saved server-side in the same
 * chat conversation (signed voice-turn endpoint), so cards/results appear
 * in chat during the call and stay after it. Barge-in is server-side: the
 * agent stops speaking and cancels its turn request when the user speaks.
 *
 * Fast start: mic capture starts in parallel with the token fetch, the
 * agent-audio wait is event-driven (TrackSubscribed, no polling), and
 * preloadCall() warms this chunk + the voice catalogue when chat opens.
 *
 * Phase 3 cleanup kept: every failure path (token fetch, connect, mic
 * publish, agent join, server disconnect, caller abort, timeout) runs one
 * idempotent cleanup — mic and remote tracks stopped, audio element
 * removed, timers cleared, listeners detached, room disconnected — so a
 * failed call never leaves a hot microphone or a ghost room behind.
 */
import { LocalAudioTrack, Room, RoomEvent, Track } from "livekit-client";
import { supabase } from "@/integrations/supabase/client";
import { sharedAudioContext } from "@/lib/audio/voiceClient";
import { TASK_UPDATE_TOPIC, parseVoiceTaskUpdate, type VoiceTaskUpdate } from "@/lib/ceyo/taskReliability";
import { fetchWithTimeout, withTimeout } from "@/lib/chat/chatStability";

export type { VoiceTaskUpdate };

export type CallPhase = "connecting" | "listening" | "thinking" | "speaking" | "reconnecting";
export type CallTurn = { role: "user" | "assistant"; text: string };

export interface RealtimeCallOptions {
  /** Server-verified identity only — persona/voice are resolved server-side. */
  botId: string;
  conversationId?: string | null;
  groupId?: string | null;
  /** Set when the bot placed the call: it speaks first and explains why. */
  reason?: string;
  languageHint?: string;
  onPhase: (phase: CallPhase) => void;
  onError: (message: string) => void;
  onTurn?: (turn: CallTurn) => void;
  /** Bot task update during the call (started/waiting/failed/finished). */
  onTaskUpdate?: (update: VoiceTaskUpdate) => void;
}

export interface RealtimeCall {
  setMuted: (muted: boolean) => void;
  interrupt: () => void;
  end: () => void;
  resumeAudio: () => Promise<boolean>;
  /** 0..1 loudness of the bot's voice right now. */
  level: () => number;
  /** Server-resolved call identity (transcript lives in this conversation). */
  callId?: string;
  conversationId?: string;
  language?: string;
  startedAt: number;
}

export type LiveCallOptions = RealtimeCallOptions & { signal?: AbortSignal };

const AGENT_JOIN_TIMEOUT_MS = 20_000;
const CONNECT_TIMEOUT_MS = 15_000;
const TOKEN_TIMEOUT_MS = 15_000;
const MIC_TIMEOUT_MS = 10_000;

function abortable<T>(work: Promise<T>, ms: number, message: string, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  const raced = withTimeout(work, ms, message);
  if (!signal) return raced;
  return Promise.race([
    raced,
    new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true })),
  ]);
}

export async function startLivekitCall(opts: LiveCallOptions): Promise<RealtimeCall> {
  const startedAt = Date.now();
  const ctx = sharedAudioContext();
  if (!ctx) throw new Error("Audio is unavailable in this browser.");
  // resume() never settles without a user gesture on some mobile browsers: never block the call on it.
  void ctx.resume().catch(() => {});
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone is unavailable in this browser.");
  const meter: AnalyserNode | null = typeof ctx.createAnalyser === "function" ? ctx.createAnalyser() : null;
  let meterGain: GainNode | null = null;
  // Silent tap: the audible path is the track's own <audio> element (below).
  // Routing a remote WebRTC track only through WebAudio is silent on
  // Chrome/Android unless an element is also playing it — that was the
  // "call connects, agent speaks, user hears nothing" bug.
  if (meter) {
    meter.fftSize = 512;
    if (typeof ctx.createGain === "function") {
      meterGain = ctx.createGain(); meterGain.gain.value = 0;
      meter.connect(meterGain); meterGain.connect(ctx.destination);
    }
  }
  const meterData = new Uint8Array(512);

  let ended = false;
  let room: Room | null = null;
  let agentSource: MediaStreamAudioSourceNode | null = null;
  let agentStream: MediaStream | null = null;
  let agentTrack: Track | null = null;
  let agentEl: HTMLMediaElement | null = null;
  let micStream: MediaStream | null = null;
  let micTrack: LocalAudioTrack | null = null;
  let phaseTimer: ReturnType<typeof setInterval> | undefined;
  let speaking = false;
  let lastChatRefresh = 0;

  const setPhase = (p: CallPhase) => { if (!ended) opts.onPhase(p); };
  // Spoken turns land in the chat server-side; nudge the open chat to
  // refresh so cards/results appear during the call (throttled).
  const refreshChat = () => {
    const now = Date.now();
    if (now - lastChatRefresh < 1000) return;
    lastChatRefresh = now;
    try { window.dispatchEvent(new Event("ceyo-action-completed")); } catch { /* no window in tests */ }
  };

  const detachAgentAudio = () => {
    try { agentSource?.disconnect(); } catch { /* gone */ }
    agentSource = null;
    try { agentTrack?.detach?.().forEach((el) => { try { el.pause(); el.remove(); } catch { /* gone */ } }); } catch { /* gone */ }
    try { agentEl?.pause(); agentEl?.remove(); } catch { /* gone */ }
    agentEl = null;
    agentStream?.getTracks().forEach((t) => { try { t.stop(); } catch { /* gone */ } });
    agentStream = null;
    agentTrack = null;
  };

  /** The one cleanup every exit runs. Idempotent; safe before the room exists. */
  const cleanup = () => {
    if (ended) return;
    ended = true;
    clearInterval(phaseTimer);
    opts.signal?.removeEventListener("abort", cleanup);
    detachAgentAudio();
    try { meter?.disconnect(); } catch { /* gone */ }
    try { meterGain?.disconnect(); } catch { /* gone */ }
    try { micTrack?.stop(); } catch { /* gone */ }
    micTrack = null;
    try { micStream?.getTracks().forEach((t) => { try { t.stop(); } catch { /* gone */ } }); } catch { /* gone */ }
    micStream = null;
    const r = room;
    room = null;
    if (r) {
      try { r.removeAllListeners?.(); } catch { /* gone */ }
      // Stop the local mic/camera tracks explicitly: disconnect alone can
      // leave the OS mic indicator on in some WebViews.
      try {
        const pubs = (r.localParticipant as unknown as { trackPublications?: Map<string, { track?: { stop?: () => void; mediaStreamTrack?: MediaStreamTrack } }> })?.trackPublications;
        pubs?.forEach((pub) => {
          try { pub.track?.mediaStreamTrack?.stop(); } catch { /* gone */ }
          try { pub.track?.stop?.(); } catch { /* gone */ }
        });
      } catch { /* gone */ }
      void Promise.resolve(r.disconnect()).catch(() => {});
    }
  };
  opts.signal?.addEventListener("abort", cleanup, { once: true });

  try {
    setPhase("connecting");
    // Mic capture in parallel with session + token fetch: permission and
    // device warm-up overlap the network instead of serializing after it.
    const micPromise = navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    }).then((stream) => { micStream = stream; if (ended) stream.getTracks().forEach((t) => t.stop()); return stream; });
    // A mic failure surfaces at publish time below; avoid unhandled rejection meanwhile.
    void micPromise.catch(() => {});
    const { data } = await abortable(supabase.auth.getSession(), TOKEN_TIMEOUT_MS, "Call setup timed out. Please retry.", opts.signal);
    if (!data.session) throw new Error("Please sign in");
    const res = await fetchWithTimeout("/api/livekit-call", {
      method: "POST",
      signal: opts.signal,
      timeoutMs: TOKEN_TIMEOUT_MS,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` },
      body: JSON.stringify({
        botId: opts.botId,
        conversationId: opts.conversationId || null,
        groupId: opts.groupId || null,
        reason: opts.reason || "",
        languageHint: opts.languageHint || "",
      }),
    });
    const body = await res.json().catch(() => ({})) as {
      url?: string; token?: string; error?: string;
      callId?: string; conversationId?: string; language?: string;
    };
    if (!res.ok || !body.url || !body.token) throw new Error(body.error || "Voice service unavailable. Please retry.");
    if (ended) throw opts.signal?.reason ?? new Error("Call cancelled");

    room = new Room({ adaptiveStream: true, dynacast: true });
    const r = room;

    let resolveAgentTrack: (() => void) | null = null;
    const agentTrackReady = new Promise<void>((resolve) => { resolveAgentTrack = resolve; });
    const attachAgentTrack = (track: Track) => {
      if (ended) return;
      detachAgentAudio();
      agentTrack = track;
      // Audible path: the track's own element (LiveKit's supported playback).
      agentEl = track.attach();
      agentEl.autoplay = true;
      void agentEl.play().catch(() => {});
      void r.startAudio?.().catch(() => {});
      // Meter tap only (silent gain above) for the speaking ring.
      const stream = new MediaStream([track.mediaStreamTrack]);
      agentStream = stream;
      try {
        agentSource = ctx.createMediaStreamSource(stream);
        if (meter) agentSource.connect(meter);
      } catch { /* ring just won't move; audio still plays via element */ }
      setPhase("listening");
      resolveAgentTrack?.();
    };
    const onTrackSubscribed = (track: Track, _publication: unknown, participant: { isLocal: boolean }) => {
      if (participant.isLocal || track.kind !== Track.Kind.Audio || agentTrack) return;
      attachAgentTrack(track);
    };
    const onTrackUnsubscribed = (track: Track) => {
      if (track !== agentTrack) return;
      detachAgentAudio();
    };
    const onData = (payload: Uint8Array, _participant: unknown, _kind: unknown, topic?: string) => {
      if (ended) return;
      if (topic === TASK_UPDATE_TOPIC) {
        const update = parseVoiceTaskUpdate(new TextDecoder().decode(payload));
        if (!update) return;
        refreshChat();
        if (opts.onTaskUpdate) opts.onTaskUpdate(update);
        else opts.onTurn?.({ role: "assistant", text: update.text });
        return;
      }
      if (topic !== "ceyo-turns") return;
      try {
        const turn = JSON.parse(new TextDecoder().decode(payload)) as CallTurn;
        if ((turn.role === "user" || turn.role === "assistant") && turn.text?.trim()) {
          refreshChat();
          opts.onTurn?.(turn);
        }
      } catch { /* ignore a bad packet */ }
    };
    r.on(RoomEvent.TrackSubscribed, onTrackSubscribed);
    r.on(RoomEvent.TrackUnsubscribed, onTrackUnsubscribed);
    r.on(RoomEvent.DataReceived, onData);
    // LiveKit reconnects on its own after a drop; surface it, and only a
    // final disconnect ends the call (with full cleanup, never a hot mic).
    r.on(RoomEvent.Reconnecting, () => setPhase("reconnecting"));
    r.on(RoomEvent.Reconnected, () => setPhase(speaking ? "speaking" : "listening"));
    r.on(RoomEvent.Disconnected, () => {
      if (ended) return;
      cleanup();
      opts.onError("Call connection dropped. Try again.");
    });

    const connecting = r.connect(body.url, body.token);
    // If we give up (timeout/abort) and the socket lands later, hang it up.
    void connecting.then(() => { if (ended) void Promise.resolve(r.disconnect()).catch(() => {}); }, () => {});
    await abortable(connecting, CONNECT_TIMEOUT_MS, "Call connection timed out. Please retry.", opts.signal);
    if (ended) throw opts.signal?.reason ?? new Error("Call cancelled");
    void r.startAudio?.().catch(() => {});
    // Publish the mic NOW, not after the agent joins: the agent's session
    // binds to the participant's tracks, and a late mic left it deaf
    // (worker logs: trackPublications: [] on every call). The capture
    // already started in parallel with the token fetch.
    await abortable(
      (async () => {
        const stream = await micPromise;
        const raw = stream.getAudioTracks()[0];
        if (!raw) throw new Error("Microphone did not start. Please retry.");
        micTrack = new LocalAudioTrack(raw);
        await r.localParticipant.publishTrack(micTrack, { source: Track.Source.Microphone });
      })().catch(async (error) => {
        // Fall back to LiveKit's own mic handling if publishing the
        // pre-captured track fails on this device/WebView.
        if (ended) throw error;
        micStream?.getTracks().forEach((t) => { try { t.stop(); } catch { /* gone */ } });
        micStream = null;
        micTrack = null;
        await r.localParticipant.setMicrophoneEnabled(true);
      }),
      MIC_TIMEOUT_MS,
      "Microphone did not start. Please retry.",
      opts.signal,
    );
    if (ended) throw opts.signal?.reason ?? new Error("Call cancelled");

    // The agent joins on dispatch; wait for its audio event (no polling).
    await abortable(
      agentTrackReady,
      AGENT_JOIN_TIMEOUT_MS,
      "Voice agent did not join. Please retry.",
      opts.signal,
    );
    if (ended) throw opts.signal?.reason ?? new Error("Call cancelled");

    const level = () => {
      if (ended) return 0;
      // Whoever is speaking drives the glow: the agent's analysed track or the
      // local mic's LiveKit audio level, whichever is louder right now.
      const mic = Math.min(1, Math.max(0, r.localParticipant.audioLevel || 0));
      if (!meter || !agentTrack) return mic;
      meter.getByteTimeDomainData(meterData);
      let sum = 0;
      for (const v of meterData) { const d = (v - 128) / 128; sum += d * d; }
      return Math.max(mic, Math.min(1, Math.sqrt(sum / meterData.length) * 4));
    };

    // Speaking phase follows the agent's real loudness (the FloatingVoice ring polls level()).
    phaseTimer = setInterval(() => {
      if (ended) return;
      const l = level();
      if (l > 0.03 && !speaking) { speaking = true; setPhase("speaking"); }
      else if (l <= 0.03 && speaking) { speaking = false; setPhase("listening"); }
    }, 150);

    return {
      callId: body.callId,
      conversationId: body.conversationId,
      language: body.language,
      startedAt,
      async resumeAudio() {
        if (ended) return false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          // A WebView's resume() may never settle without a gesture: never hang the caller.
          await Promise.race([Promise.all([ctx.resume(), r.startAudio?.()]), new Promise<void>((resolve) => { timer = setTimeout(resolve, 3000); })]);
          void agentEl?.play().catch(() => {});
          return !ended && (ctx.state === "running" || r.canPlaybackAudio);
        } catch { return false; } finally { clearTimeout(timer); }
      },
      level,
      setMuted(next) {
        if (ended) return;
        if (micTrack) void (next ? micTrack.mute() : micTrack.unmute()).catch(() => {});
        else void r.localParticipant.setMicrophoneEnabled(!next).catch(() => {});
      },
      interrupt() {
        if (ended) return;
        // Barge-in is server-side: the agent stops when it hears the user
        // speak and cancels its turn request. Locally, just return to
        // listening so the UI follows the user cutting in.
        speaking = false;
        setPhase("listening");
      },
      end: cleanup,
    };
  } catch (error) {
    // Any failure before the call is live — token, connect, mic, agent join,
    // abort, timeout — tears everything down before the error surfaces.
    cleanup();
    throw error;
  }
}
