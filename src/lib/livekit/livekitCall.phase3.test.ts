import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  mode: "join" as "join" | "no-agent" | "hang-connect" | "mic-fail",
  room: null as any,
}));

vi.mock("livekit-client", () => {
  class FakeRoom {
    handlers: Record<string, Function[]> = {};
    disconnected = 0;
    micStop = vi.fn();
    connectResolve: (() => void) | null = null;
    localParticipant = {
      audioLevel: 0,
      trackPublications: new Map([["mic", { track: { mediaStreamTrack: { stop: () => this.micStop() }, stop: () => {} } }]]),
      setMicrophoneEnabled: vi.fn(async () => {
        if (state.mode === "mic-fail") throw new Error("mic denied");
      }),
      publishTrack: vi.fn(async () => {
        if (state.mode === "mic-fail") throw new Error("mic denied");
      }),
    };
    constructor() { state.room = this; }
    on(event: string, cb: Function) { (this.handlers[event] ??= []).push(cb); }
    off(event: string, cb: Function) { this.handlers[event] = (this.handlers[event] || []).filter((f) => f !== cb); }
    removeAllListeners() { this.handlers = {}; }
    emit(event: string, ...args: unknown[]) { for (const cb of [...(this.handlers[event] || [])]) cb(...args); }
    async connect() {
      if (state.mode === "hang-connect") {
        await new Promise<void>((resolve) => { this.connectResolve = resolve; });
        return;
      }
      if (state.mode === "join") {
        const el = { autoplay: false, play: async () => {}, pause: vi.fn(), remove: vi.fn() };
        const track = {
          kind: "audio",
          mediaStreamTrack: { id: "agent", stop: vi.fn() },
          attach: () => el,
          detach: () => [el],
        };
        this.agentEl = el;
        this.emit("trackSubscribed", track, {}, { isLocal: false });
      }
    }
    agentEl: any = null;
    async disconnect() { this.disconnected++; }
    async startAudio() {}
    canPlaybackAudio = true;
  }
  class FakeLocalAudioTrack {
    constructor(public mediaStreamTrack: any) {}
    async mute() {}
    async unmute() {}
    stop() { this.mediaStreamTrack?.stop?.(); }
  }
  return {
    Room: FakeRoom,
    LocalAudioTrack: FakeLocalAudioTrack,
    RoomEvent: {
      TrackSubscribed: "trackSubscribed", TrackUnsubscribed: "trackUnsubscribed",
      DataReceived: "dataReceived", Disconnected: "disconnected",
      Reconnecting: "reconnecting", Reconnected: "reconnected",
    },
    Track: { Kind: { Audio: "audio", Video: "video" }, Source: { Microphone: "microphone" } },
  };
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "test-only" } } }) } },
}));
vi.mock("@/lib/audio/voiceClient", () => ({
  sharedAudioContext: () => ({
    state: "running", destination: {}, resume: async () => {},
    createAnalyser: () => ({ fftSize: 512, connect() {}, disconnect: vi.fn(), getByteTimeDomainData(a: Uint8Array) { a.fill(128); } }),
    createGain: () => ({ gain: { value: 0 }, connect() {}, disconnect: vi.fn() }),
    createMediaStreamSource: () => ({ connect() {}, disconnect: vi.fn() }),
  }),
}));

import { startLivekitCall } from "./livekitCall";

const opts = {
  botId: "123e4567-e89b-12d3-a456-426614174001", languageHint: "ar",
  onPhase: vi.fn(), onError: vi.fn(),
};

beforeEach(() => {
  vi.clearAllMocks();
  state.mode = "join";
  state.room = null;
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ url: "wss://test.livekit.cloud", token: "t" })));
  vi.stubGlobal("MediaStream", class { tracks: any[]; constructor(t: any[] = []) { this.tracks = t; } getTracks() { return this.tracks; } });
  Object.defineProperty(globalThis.navigator, "mediaDevices", { value: { getUserMedia: async () => { const t = { id: "mic", stop: () => state.room?.micStop() }; return { getAudioTracks: () => [t], getTracks: () => [t] }; } }, configurable: true });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("phase 3 call cleanup", () => {
  it("agent never joins: timeout disconnects the room and stops the mic", async () => {
    vi.useFakeTimers();
    state.mode = "no-agent";
    const p = startLivekitCall({ ...opts });
    const assertion = expect(p).rejects.toThrow(/did not join/);
    await vi.advanceTimersByTimeAsync(22_000);
    await assertion;
    expect(state.room.disconnected).toBeGreaterThanOrEqual(1);
    expect(state.room.micStop).toHaveBeenCalled();
    expect(Object.keys(state.room.handlers)).toHaveLength(0);
  });

  it("mic publish failure cleans up the room", async () => {
    state.mode = "mic-fail";
    await expect(startLivekitCall({ ...opts })).rejects.toThrow("mic denied");
    expect(state.room.disconnected).toBeGreaterThanOrEqual(1);
    expect(state.room.micStop).toHaveBeenCalled();
  });

  it("server disconnect mid-call: error surfaces, mic stopped, audio element removed", async () => {
    const onError = vi.fn();
    const call = await startLivekitCall({ ...opts, onError });
    state.room.emit("disconnected");
    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/dropped/));
    expect(state.room.micStop).toHaveBeenCalled();
    expect(state.room.agentEl.remove).toHaveBeenCalled();
    expect(state.room.disconnected).toBeGreaterThanOrEqual(1);
    call.end(); // idempotent
    expect(call.level()).toBe(0);
  });

  it("abort during connect disconnects, and a late socket landing is hung up", async () => {
    state.mode = "hang-connect";
    const ctl = new AbortController();
    const p = startLivekitCall({ ...opts, signal: ctl.signal });
    await vi.waitFor(() => expect(state.room).not.toBeNull());
    ctl.abort(new Error("cancelled by user"));
    await expect(p).rejects.toThrow("cancelled by user");
    expect(state.room.disconnected).toBeGreaterThanOrEqual(1);
    expect(state.room.micStop).toHaveBeenCalled();
    const before = state.room.disconnected;
    state.room.connectResolve?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(state.room.disconnected).toBeGreaterThan(before);
  });

  it("reconnecting is surfaced as a phase, then listening resumes", async () => {
    const phases: string[] = [];
    const call = await startLivekitCall({ ...opts, onPhase: (p) => phases.push(p) });
    state.room.emit("reconnecting");
    state.room.emit("reconnected");
    expect(phases).toContain("reconnecting");
    expect(phases[phases.length - 1]).toBe("listening");
    call.end();
    expect(state.room.micStop).toHaveBeenCalled();
  });

  it("token endpoint failure creates no room (mic capture started in parallel is stopped)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error: "Voice service unavailable" }, { status: 503 })));
    await expect(startLivekitCall({ ...opts })).rejects.toThrow(/unavailable/);
    expect(state.room).toBeNull();
  });
});
