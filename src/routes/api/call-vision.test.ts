import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { handlersOf, post, fakeAuth, makeDb } from "./testHelpers";

const { mockAuth, mockUsage, mockKey } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockUsage: { checkUsageAvailable: vi.fn(), chargeUsage: vi.fn(), usageFailure: vi.fn() },
  mockKey: vi.fn(),
}));
vi.mock("@/lib/ceyo/auth.server", () => ({ authenticate: mockAuth }));
vi.mock("@/lib/ceyo/usage.server", () => mockUsage);
vi.mock("@/lib/keys/providerKey.server", () => ({
  getProviderKey: mockKey,
  markProviderKeyFailed: vi.fn(async () => {}),
  isKeyFailure: (status: number) => [401, 402, 403, 429].includes(status) || status >= 500,
}));

import { Route } from "./call-vision";

const JPEG = "data:image/jpeg;base64,/9j/4AAQ";
const call = (body: unknown) => post(Route, body, { url: "https://x/api/call-vision" });

describe("POST /api/call-vision", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue(fakeAuth(makeDb(), "user-1"));
    mockUsage.checkUsageAvailable.mockResolvedValue(undefined);
    mockUsage.chargeUsage.mockResolvedValue(undefined);
    mockKey.mockResolvedValue("cerebras-key");
    vi.stubGlobal("fetch", vi.fn());
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: "A person holding a book." } }] }),
    } as unknown as Response);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null);
    const res = await call({ image: JPEG, source: "camera" });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Please sign in" });
  });

  it("returns the usage failure when the account has no access", async () => {
    const failure = new Response(JSON.stringify({ error: "nope" }), { status: 402 });
    mockUsage.checkUsageAvailable.mockRejectedValue(new Error("nope"));
    mockUsage.usageFailure.mockReturnValue(failure);
    const res = await call({ image: JPEG, source: "camera" });
    expect(res.status).toBe(402);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [null],
    [{}],
    [{ source: "camera" }],
    [{ image: JPEG }],
    [{ image: "data:image/png;base64,abcd", source: "camera" }],
    [{ image: "data:image/jpeg;base64,abcd", source: "phone" }],
    [{ image: "data:image/jpeg;base64,abcd", source: "camera", language: "x".repeat(13) }],
    [{ image: "data:image/jpeg;base64," + "a".repeat(600_000), source: "camera" }],
    [{ image: 5, source: "camera" }],
  ])("returns 400 for an invalid frame: %j", async (body) => {
    const res = await call(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid frame" });
  });

  it("returns 503 when the Cerebras key is not configured", async () => {
    mockKey.mockResolvedValue(null);
    const res = await call({ image: JPEG, source: "camera" });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "Vision is not configured" });
  });

  it("returns the usage failure when charging fails", async () => {
    const failure = new Response(JSON.stringify({ error: "out" }), { status: 402 });
    mockUsage.chargeUsage.mockRejectedValue(new Error("out"));
    mockUsage.usageFailure.mockReturnValue(failure);
    const res = await call({ image: JPEG, source: "camera" });
    expect(res.status).toBe(402);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("describes a camera frame with the camera prompt", async () => {
    const res = await call({ image: JPEG, source: "camera", language: "en" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ description: "A person holding a book." });
    const sent = JSON.parse(vi.mocked(fetch).mock.calls[0][1].body as string);
    expect(sent.messages[1].content[0].text).toContain("front or back camera");
    expect(sent.messages[1].content[1].image_url.url).toBe(JPEG);
    expect(sent.model).toBeTruthy();
    expect(sent.max_completion_tokens).toBe(220);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("describes a screen frame with the screen prompt", async () => {
    await call({ image: JPEG, source: "screen" });
    const sent = JSON.parse(vi.mocked(fetch).mock.calls[0][1].body as string);
    expect(sent.messages[1].content[0].text).toContain("shared screen");
  });

  it("asks for Arabic text to be quoted exactly for Arabic languages", async () => {
    await call({ image: JPEG, source: "camera", language: "ar-EG" });
    const sent = JSON.parse(vi.mocked(fetch).mock.calls[0][1].body as string);
    expect(sent.messages[0].content).toContain("quote any Arabic text exactly");
  });

  it("strips <think> blocks and trims the description to 600 chars", async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: "<think>hidden</think>  " + "x".repeat(700) } }] }),
    } as unknown as Response);
    const res = await call({ image: JPEG, source: "camera" });
    const body = await res.json();
    expect(body.description).not.toContain("hidden");
    expect(body.description.length).toBe(600);
  });

  it("returns an empty description when the model has no content", async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [] }),
    } as unknown as Response);
    const res = await call({ image: JPEG, source: "camera" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ description: "" });
  });

  it("returns 502 when the Cerebras request fails", async () => {
    vi.mocked(fetch).mockResolvedValue({ ok: false, status: 500 } as unknown as Response);
    const res = await call({ image: JPEG, source: "camera" });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "Vision unavailable" });
  });

  it("returns 429 when Cerebras rate-limits", async () => {
    vi.mocked(fetch).mockResolvedValue({ ok: false, status: 429 } as unknown as Response);
    const res = await call({ image: JPEG, source: "camera" });
    expect(res.status).toBe(429);
  });

  it("returns 502 when fetch itself throws", async () => {
    vi.mocked(fetch).mockRejectedValue(new Error("network down"));
    const res = await call({ image: JPEG, source: "camera" });
    expect(res.status).toBe(502);
  });
});
