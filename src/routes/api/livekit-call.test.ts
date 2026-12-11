import { describe, expect, it, vi, beforeEach } from "vitest";
import { handlersOf, post, fakeAuth, makeDb, makeQuery } from "./testHelpers";

const { mockAuth, mockUsage, mockCallLang, mockCreds, mockToken, mockNative } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockUsage: { checkUsageAvailable: vi.fn(), usageFailure: vi.fn() },
  mockCallLang: vi.fn(),
  mockCreds: { requireLivekitCredentialsAsync: vi.fn(), LIVEKIT_NOT_CONFIGURED: "LiveKit is not configured" },
  mockToken: { mintLivekitCallToken: vi.fn() },
  mockNative: { nativeVoiceIdentity: vi.fn() },
}));
vi.mock("@/lib/ceyo/auth.server", () => ({ authenticate: mockAuth }));
vi.mock("@/lib/ceyo/usage.server", () => mockUsage);
vi.mock("@/lib/calls/callLanguage.server", () => ({ callLanguage: mockCallLang }));
vi.mock("@/lib/livekit/credentials.server", () => mockCreds);
vi.mock("@/lib/livekit/token.server", () => mockToken);
vi.mock("@/lib/livekit/session", () => ({ LIVEKIT_DEFAULT_VOICE_ID: "default-voice" }));
vi.mock("@/lib/audio/nativeVoiceIdentity", () => mockNative);

import { Route } from "./livekit-call";

const call = (body: unknown) => post(Route, body, { url: "https://x/api/livekit-call" });

describe("POST /api/livekit-call", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue(fakeAuth(makeDb(), "user-1"));
    mockUsage.checkUsageAvailable.mockResolvedValue(undefined);
    mockCallLang.mockImplementation(async (_db: unknown, _uid: string, lang: string) => lang || "en");
    mockCreds.requireLivekitCredentialsAsync.mockResolvedValue({ url: "wss://lk", key: "k", secret: "s" });
    mockToken.mintLivekitCallToken.mockResolvedValue({ token: "lk-token", url: "wss://lk" });
    mockNative.nativeVoiceIdentity.mockReturnValue({ voiceId: "voice-9", language: "ar" });
  });

  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null);
    const res = await call({});
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Please sign in" });
  });

  it("returns the usage failure when the account has no access", async () => {
    const failure = new Response(JSON.stringify({ error: "nope" }), { status: 402 });
    mockUsage.checkUsageAvailable.mockRejectedValue(new Error("nope"));
    mockUsage.usageFailure.mockReturnValue(failure);
    const res = await call({});
    expect(res.status).toBe(402);
    expect(mockToken.mintLivekitCallToken).not.toHaveBeenCalled();
  });

  it.each([
    [null],
    [{ agentName: "x".repeat(121) }],
    [{ agentPrompt: "x".repeat(6001) }],
    [{ reason: "x".repeat(2001) }],
    [{ voiceId: "x".repeat(121) }],
    [{ language: "x".repeat(21) }],
    [{ native: "yes" }],
  ])("returns 400 for an invalid body: %j", async (body) => {
    const res = await call(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid voice request" });
  });

  it("mints a token with a room named after the caller", async () => {
    const res = await call({ agentName: "Sam", agentPrompt: "Be kind.", reason: "check-in", voiceId: "v-1", language: "en" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ token: "lk-token", url: "wss://lk", agentName: "Sam", language: "en" });
    const [creds, opts] = mockToken.mintLivekitCallToken.mock.calls[0];
    expect(creds).toEqual({ url: "wss://lk", key: "k", secret: "s" });
    expect(opts.room).toMatch(/^ceyo-call-user-1-[0-9a-f]{8}$/);
    expect(opts.identity).toBe("user-user-1");
    expect(opts.metadata).toEqual({ agentName: "Sam", agentPrompt: "Be kind.", reason: "check-in", voiceId: "v-1", language: "en" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("uses the default voice when none is given", async () => {
    await call({});
    const opts = mockToken.mintLivekitCallToken.mock.calls[0][1];
    expect(opts.metadata.voiceId).toBe("default-voice");
    expect(opts.metadata.language).toBe("en");
    expect(opts.name).toBeUndefined();
  });

  it("returns 503 when LiveKit is not configured", async () => {
    mockCreds.requireLivekitCredentialsAsync.mockImplementation(() => { throw new Error("missing"); });
    const res = await call({});
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "LiveKit is not configured" });
  });

  it("returns 409 when the native flow has no primary bot", async () => {
    mockAuth.mockResolvedValue(fakeAuth(makeDb({ profiles: { data: { primary_bot_id: null } } }), "user-1"));
    const res = await call({ native: true });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Set up your primary bot in Ceyo first" });
  });

  it("returns 404 when the native primary bot is missing", async () => {
    mockAuth.mockResolvedValue(fakeAuth(makeDb({
      profiles: { data: { primary_bot_id: "bot-1" } },
      bots: { data: null },
    }), "user-1"));
    const res = await call({ native: true });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Primary bot unavailable" });
  });

  it("returns 409 when the native bot has no voice set up", async () => {
    mockNative.nativeVoiceIdentity.mockReturnValue({ voiceId: "", language: "en" });
    mockAuth.mockResolvedValue(fakeAuth(makeDb({
      profiles: { data: { primary_bot_id: "bot-1" } },
      bots: { data: { name: "Sam", instructions: "Be kind.", look: {} } },
    }), "user-1"));
    const res = await call({ native: true });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Open a voice call in Ceyo once to set up your bot's voice" });
  });

  it("resolves the native flow from the primary bot", async () => {
    mockAuth.mockResolvedValue(fakeAuth(makeDb({
      profiles: { data: { primary_bot_id: "bot-1" } },
      bots: { data: { name: "Sam", instructions: "Be kind.", look: { voice: "x" } } },
    }), "user-1"));
    const res = await call({ native: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ token: "lk-token", url: "wss://lk", agentName: "Sam", language: "ar" });
    const opts = mockToken.mintLivekitCallToken.mock.calls[0][1];
    expect(opts.metadata).toEqual({ agentName: "Sam", agentPrompt: "Be kind.", reason: "", voiceId: "voice-9", language: "ar" });
  });
});
