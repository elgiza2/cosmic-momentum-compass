import { describe, expect, it, vi, beforeEach } from "vitest";
import { handlersOf, post, fakeAuth, makeDb } from "./testHelpers";

const { mockAuth, mockUsage, mockCreds, mockSpeech } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockUsage: { checkUsageAvailable: vi.fn(), chargeUsage: vi.fn(), usageFailure: vi.fn() },
  mockCreds: { requireLivekitCredentialsAsync: vi.fn(), LIVEKIT_NOT_CONFIGURED: "LiveKit is not configured" },
  mockSpeech: { decodeWav: vi.fn(), transcribePcm: vi.fn() },
}));
vi.mock("@/lib/ceyo/auth.server", () => ({ authenticate: mockAuth }));
vi.mock("@/lib/ceyo/usage.server", () => mockUsage);
vi.mock("@/lib/livekit/credentials.server", () => mockCreds);
vi.mock("@/lib/livekit/speech.server", () => mockSpeech);

import { Route } from "./voice-transcribe";

const POST = handlersOf(Route).POST;
// The jsdom/undici environment cannot parse a real multipart body
// (request.formData() throws a webidl assertion), so the tests call the
// handler with a request stub whose formData() returns the built form.
const call = (file: File | null, name = "rec.wav") => {
  const form = new FormData();
  if (file !== null) form.append("file", file, name);
  return POST({ request: { formData: async () => form, signal: new AbortController().signal } });
};
const wav = (size: number, type = "audio/wav") =>
  new File([new Uint8Array(size)], "rec.wav", { type });

describe("POST /api/voice-transcribe", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue(fakeAuth(makeDb(), "user-1"));
    mockUsage.checkUsageAvailable.mockResolvedValue(undefined);
    mockUsage.chargeUsage.mockResolvedValue(undefined);
    mockCreds.requireLivekitCredentialsAsync.mockResolvedValue({ url: "wss://x", key: "k", secret: "s" });
    mockSpeech.decodeWav.mockReturnValue({ samples: new Int16Array([1, 2, 3]), sampleRate: 16000 });
    mockSpeech.transcribePcm.mockResolvedValue({ text: "hello world" });
  });

  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null);
    const res = await call(wav(100));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Please sign in" });
  });

  it("returns the usage failure when the account has no access", async () => {
    const failure = new Response(JSON.stringify({ error: "no access" }), { status: 402 });
    mockUsage.checkUsageAvailable.mockRejectedValue(new Error("no access"));
    mockUsage.usageFailure.mockReturnValue(failure);
    const res = await call(wav(100));
    expect(res.status).toBe(402);
    expect(mockSpeech.decodeWav).not.toHaveBeenCalled();
  });

  it.each([
    ["no file at all", null],
    ["empty file", wav(0)],
    ["over 20 MB", wav(20 * 1024 * 1024 + 1)],
    ["image mime", wav(100, "image/png")],
    ["text mime", wav(100, "text/plain")],
    ["no mime", wav(100, "")],
  ])("returns 400 for %s", async (_label, file) => {
    const res = await call(file);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Upload an audio recording smaller than 20 MB." });
  });

  it("accepts audio/* and video/* mimes", async () => {
    for (const type of ["audio/wav", "audio/webm", "audio/mpeg", "video/mp4", "video/webm"]) {
      const res = await call(wav(100, type));
      expect(res.status, type).toBe(200);
      expect(await res.json()).toEqual({ text: "hello world" });
    }
  });

  it("accepts a file of exactly 20 MB (the limit is exclusive)", async () => {
    const res = await call(wav(20 * 1024 * 1024));
    expect(res.status).toBe(200);
  });

  it("accepts a file one byte under the 20 MB limit", async () => {
    const res = await call(wav(20 * 1024 * 1024 - 1));
    expect(res.status).toBe(200);
  });

  it("returns 400 when the file is not a WAV", async () => {
    mockSpeech.decodeWav.mockImplementation(() => { throw new Error("not wav"); });
    const res = await call(wav(100));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Upload a WAV recording." });
    expect(mockSpeech.transcribePcm).not.toHaveBeenCalled();
  });

  it("returns 503 when LiveKit is not configured", async () => {
    mockCreds.requireLivekitCredentialsAsync.mockImplementation(() => { throw new Error("missing"); });
    const res = await call(wav(100));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "LiveKit is not configured" });
  });

  it("returns the usage failure when charging fails", async () => {
    const failure = new Response(JSON.stringify({ error: "out" }), { status: 402 });
    mockUsage.chargeUsage.mockRejectedValue(new Error("out"));
    mockUsage.usageFailure.mockReturnValue(failure);
    const res = await call(wav(100));
    expect(res.status).toBe(402);
    expect(mockSpeech.decodeWav).not.toHaveBeenCalled();
  });

  it("decodes the WAV bytes and transcribes them", async () => {
    const res = await call(wav(100));
    expect(res.status).toBe(200);
    expect(mockSpeech.decodeWav).toHaveBeenCalledTimes(1);
    expect(mockSpeech.decodeWav.mock.calls[0][0].length).toBe(100);
    expect(mockSpeech.transcribePcm).toHaveBeenCalledWith(
      { url: "wss://x", key: "k", secret: "s" },
      { samples: new Int16Array([1, 2, 3]), sampleRate: 16000 },
    );
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("returns 502 when transcription throws", async () => {
    mockSpeech.transcribePcm.mockRejectedValue(new Error("stt down"));
    const res = await call(wav(100));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "Could not transcribe the recording." });
  });

  it("returns 502 when the form cannot be read", async () => {
    const res = await POST({ request: { formData: async () => { throw new Error("bad multipart"); }, signal: new AbortController().signal } });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "Could not transcribe the recording." });
  });
});
