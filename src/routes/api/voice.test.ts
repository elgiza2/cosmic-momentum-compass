import { describe, expect, it, vi, beforeEach } from "vitest";
import { handlersOf, post, fakeAuth, makeDb, makeQuery } from "./testHelpers";

const { mockAuth, mockUsage, mockCreds, mockSpeech, mockCatalogue } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockUsage: { checkUsageAvailable: vi.fn(), chargeUsage: vi.fn(), usageFailure: vi.fn() },
  mockCreds: { requireLivekitCredentialsAsync: vi.fn(), LIVEKIT_NOT_CONFIGURED: "LiveKit is not configured" },
  mockSpeech: { synthesizeSpeech: vi.fn() },
  mockCatalogue: { buildVoiceCatalogue: vi.fn(), storedVoicesFromLooks: vi.fn() },
}));
vi.mock("@/lib/ceyo/auth.server", () => ({ authenticate: mockAuth }));
vi.mock("@/lib/ceyo/usage.server", () => mockUsage);
vi.mock("@/lib/livekit/credentials.server", () => mockCreds);
vi.mock("@/lib/livekit/speech.server", () => mockSpeech);
vi.mock("@/lib/livekit/catalogue", () => mockCatalogue);

import { Route } from "./voice";

const H = handlersOf(Route);
const get = (headers?: Record<string, string>) =>
  H.GET({ request: new Request("https://x/api/voice", { headers }) });
const postCall = (body: unknown) => post(Route, body, { url: "https://x/api/voice" });

describe("GET /api/voice — voice catalogue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue(fakeAuth(makeDb(), "user-1"));
    mockCatalogue.storedVoicesFromLooks.mockReturnValue(["voice-a"]);
    mockCatalogue.buildVoiceCatalogue.mockReturnValue([{ id: "v1", name: "Voice 1" }]);
  });

  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null);
    const res = await get();
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Please sign in" });
  });

  it("returns the catalogue built from the caller's stored bot voices", async () => {
    const db = makeDb({ bots: { data: [{ look: { voice: "x" } }, { look: null }] } });
    mockAuth.mockResolvedValue(fakeAuth(db, "user-1"));
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ voices: [{ id: "v1", name: "Voice 1" }] });
    expect(mockCatalogue.storedVoicesFromLooks).toHaveBeenCalledWith([{ voice: "x" }, null]);
    expect(mockCatalogue.buildVoiceCatalogue).toHaveBeenCalledWith(["voice-a"]);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("does not gate the catalogue on usage", async () => {
    await get();
    expect(mockUsage.checkUsageAvailable).not.toHaveBeenCalled();
  });
});

describe("POST /api/voice — speech synthesis", () => {
  const WAV = new Uint8Array([82, 73, 70, 70]);
  const VOICE_ID = "123e4567-e89b-12d3-a456-426614174000";

  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue(fakeAuth(makeDb(), "user-1"));
    mockUsage.checkUsageAvailable.mockResolvedValue(undefined);
    mockUsage.chargeUsage.mockResolvedValue(undefined);
    mockCreds.requireLivekitCredentialsAsync.mockResolvedValue({ url: "wss://x", key: "k", secret: "s" });
    mockSpeech.synthesizeSpeech.mockResolvedValue({ wav: WAV });
  });

  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null);
    const res = await postCall({ text: "hi", voiceId: VOICE_ID });
    expect(res.status).toBe(401);
  });

  it("returns the usage failure when the account has no access", async () => {
    const failure = new Response(JSON.stringify({ error: "no access" }), { status: 402 });
    mockUsage.checkUsageAvailable.mockRejectedValue(new Error("no access"));
    mockUsage.usageFailure.mockReturnValue(failure);
    const res = await postCall({ text: "hi", voiceId: VOICE_ID });
    expect(res.status).toBe(402);
    expect(mockUsage.usageFailure).toHaveBeenCalled();
  });

  it.each([
    [null],
    [{}],
    [{ text: "" }],
    [{ text: "   " }],
    [{ text: "x".repeat(5001) }],
    [{ voiceId: "v1" }],
    [{ text: "hi" }],
    [{ text: "hi", voiceId: "v1", language: "xx-too-long-language-code" }],
    [{ text: "hi", voiceId: "v1", extra: "ignored", language: "en" }],
  ])("returns 400 for an invalid speech body: %j", async (body) => {
    const res = await postCall(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid speech request" });
  });

  it("returns the WAV audio with no-store headers", async () => {
    const res = await postCall({ text: "hello", voiceId: VOICE_ID, language: "ar-EG" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/wav");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Array.from(new Uint8Array(await res.arrayBuffer()))).toEqual([82, 73, 70, 70]);
    expect(mockSpeech.synthesizeSpeech).toHaveBeenCalledWith(
      { url: "wss://x", key: "k", secret: "s" },
      { text: "hello", voiceId: VOICE_ID, language: "ar-EG" },
    );
  });

  it("charges usage before synthesizing", async () => {
    await postCall({ text: "hello", voiceId: VOICE_ID });
    expect(mockUsage.chargeUsage).toHaveBeenCalledWith("user-1", expect.stringMatching(/^speech:[0-9a-f-]{36}$/));
  });

  it("returns the usage failure when charging fails", async () => {
    const failure = new Response(JSON.stringify({ error: "out of credits" }), { status: 402 });
    mockUsage.chargeUsage.mockRejectedValue(new Error("out"));
    mockUsage.usageFailure.mockReturnValue(failure);
    const res = await postCall({ text: "hello", voiceId: VOICE_ID });
    expect(res.status).toBe(402);
    expect(mockSpeech.synthesizeSpeech).not.toHaveBeenCalled();
  });

  it("returns 503 when LiveKit is not configured", async () => {
    mockCreds.requireLivekitCredentialsAsync.mockImplementation(() => { throw new Error("missing"); });
    const res = await postCall({ text: "hello", voiceId: VOICE_ID });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "LiveKit is not configured" });
  });

  it("returns 503 when synthesis reports not configured", async () => {
    mockSpeech.synthesizeSpeech.mockRejectedValue(new Error("livekit not configured"));
    const res = await postCall({ text: "hello", voiceId: VOICE_ID });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "LiveKit is not configured" });
  });

  it("returns 502 when synthesis fails for another reason", async () => {
    mockSpeech.synthesizeSpeech.mockRejectedValue(new Error("timeout"));
    const res = await postCall({ text: "hello", voiceId: VOICE_ID });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "Voice service unavailable. Please try again." });
  });
});
