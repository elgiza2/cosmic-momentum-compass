import { describe, expect, it, vi, beforeEach } from "vitest";
import { handlersOf } from "../testHelpers";

const { mockEqual, mockWebhookSecret, mockCredential, mockReceive, mockHandleX, mockSecret, mockPoll } = vi.hoisted(() => ({
  mockEqual: vi.fn(),
  mockWebhookSecret: vi.fn(),
  mockCredential: vi.fn(),
  mockReceive: vi.fn(),
  mockHandleX: vi.fn(),
  mockSecret: vi.fn(),
  mockPoll: vi.fn(),
}));
vi.mock("@/lib/channels/security", () => ({
  equalSecret: mockEqual,
  webhookSecret: mockWebhookSecret,
}));
vi.mock("@/lib/channels/credentials.server", () => ({ channelCredential: mockCredential, telegramBotToken: mockCredential }));
vi.mock("@/lib/channels/telegram.server", () => ({ receiveTelegram: mockReceive }));
vi.mock("@/lib/channels/xWebhook.server", () => ({ handleXWebhook: mockHandleX }));
vi.mock("@/lib/ceyo/runtimeCredentials.server", () => ({ schedulerSecret: mockSecret }));
vi.mock("@/lib/channels/xPoll.server", () => ({ pollXMessages: mockPoll }));

import { Route as TelegramRoute } from "./channels/telegram";
import { Route as XPollRoute } from "./channels/x-poll";
import { Route as XChatRoute } from "./channels/xchat";

describe("POST /api/public/channels/telegram", () => {
  const POST = handlersOf(TelegramRoute).POST;
  const call = (body: string, sig?: string) =>
    POST({
      request: new Request("https://x/api/public/channels/telegram", {
        method: "POST",
        headers: sig ? { "X-Telegram-Bot-Api-Secret-Token": sig } : {},
        body,
      }),
    });

  beforeEach(() => {
    vi.clearAllMocks();
    mockCredential.mockResolvedValue("tg-bot-token");
    mockWebhookSecret.mockResolvedValue("webhook-secret");
    mockEqual.mockImplementation((a: string, b: string) => a === b);
    mockReceive.mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
  });

  it("returns 503 when the channel token is not configured", async () => {
    mockCredential.mockResolvedValue(null);
    const res = await call("{}");
    expect(res.status).toBe(503);
    expect(await res.text()).toBe("Channel unavailable");
  });

  it("returns 503 when reading the credential fails", async () => {
    mockCredential.mockRejectedValue(new Error("vault down"));
    const res = await call("{}");
    expect(res.status).toBe(503);
  });

  it("returns 401 when the webhook secret does not match", async () => {
    mockEqual.mockReturnValue(false);
    const res = await call("{}", "wrong");
    expect(res.status).toBe(401);
    expect(await res.text()).toBe("Unauthorized");
    expect(mockReceive).not.toHaveBeenCalled();
  });

  it("returns 401 when the secret header is missing", async () => {
    const res = await call("{}");
    expect(res.status).toBe(401);
  });

  it("returns 413 for updates over 100,000 chars", async () => {
    const res = await call("x".repeat(100_001), "webhook-secret");
    expect(res.status).toBe(413);
    expect(await res.text()).toBe("Update too large");
    expect(mockReceive).not.toHaveBeenCalled();
  });

  it("accepts an update of exactly 100,000 chars (the limit is exclusive)", async () => {
    const res = await call(" ".repeat(99_998) + "{}", "webhook-secret");
    expect(res.status).toBe(200);
    expect(mockReceive).toHaveBeenCalledWith({}, "tg-bot-token", "https://x");
  });

  it("returns 400 for an update that is not JSON", async () => {
    const res = await call("{not json", "webhook-secret");
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("Invalid update");
  });

  it("passes a valid update to the receiver with the token and origin", async () => {
    const res = await call('{"update_id": 7}', "webhook-secret");
    expect(res.status).toBe(200);
    expect(mockReceive).toHaveBeenCalledWith({ update_id: 7 }, "tg-bot-token", "https://x");
    expect(mockWebhookSecret).toHaveBeenCalledWith("tg-bot-token");
  });
});

describe("POST /api/public/channels/x-poll", () => {
  const POST = handlersOf(XPollRoute).POST;
  const call = (auth?: string) =>
    POST({
      request: new Request("https://x/api/public/channels/x-poll", {
        method: "POST",
        headers: auth ? { authorization: auth } : {},
      }),
    });

  beforeEach(() => {
    vi.clearAllMocks();
    mockSecret.mockResolvedValue("cron-secret");
    mockPoll.mockResolvedValue({ polled: 3 });
  });

  it("returns 401 without the bearer secret", async () => {
    const res = await call("Bearer wrong");
    expect(res.status).toBe(401);
    expect(mockPoll).not.toHaveBeenCalled();
  });

  it("returns 401 when no secret is configured", async () => {
    mockSecret.mockResolvedValue(null);
    const res = await call("Bearer x");
    expect(res.status).toBe(401);
  });

  it("returns the poll result", async () => {
    const res = await call("Bearer cron-secret");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ polled: 3 });
  });

  it("returns { error: true } when polling throws", async () => {
    mockPoll.mockRejectedValue(new Error("x down"));
    const res = await call("Bearer cron-secret");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ error: true });
  });
});

describe("/api/public/channels/xchat", () => {
  const H = handlersOf(XChatRoute);

  beforeEach(() => {
    vi.clearAllMocks();
    mockHandleX.mockResolvedValue(new Response("x-ok"));
  });

  it("delegates GET to the X webhook handler", async () => {
    const req = new Request("https://x/api/public/channels/xchat?crc_token=abc");
    const res = await H.GET({ request: req });
    expect(await res.text()).toBe("x-ok");
    expect(mockHandleX).toHaveBeenCalledWith(req, mockCredential);
  });

  it("delegates POST to the X webhook handler", async () => {
    const req = new Request("https://x/api/public/channels/xchat", { method: "POST", body: "{}" });
    await H.POST({ request: req });
    expect(mockHandleX).toHaveBeenCalledWith(req, mockCredential);
  });
});
