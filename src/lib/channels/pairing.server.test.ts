// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

const mocks = vi.hoisted(() => ({
  credential: vi.fn(),
  telegram: vi.fn(),
  adminInsert: vi.fn(),
  adminDelete: vi.fn(),
}));
vi.mock("./credentials.server", () => ({
  channelCredential: (...args: unknown[]) => mocks.credential(...args),
  telegramBotToken: (...args: unknown[]) => mocks.credential(...args),
}));
vi.mock("@/lib/keys/telegram.server", () => ({
  telegramRequest: (...args: unknown[]) => mocks.telegram(...args),
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: () => ({
      insert: (...args: unknown[]) => mocks.adminInsert(...args),
      delete: () => ({ eq: () => ({ eq: () => ({ lt: (...args: unknown[]) => mocks.adminDelete(...args) }) }) }),
    }),
  },
}));

import { createChannelCode, createTelegramPairing } from "./pairing.server";

function fakeDb(bot: Record<string, unknown> | null, error: unknown = null) {
  return {
    from: () => ({
      select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: bot, error }) }) }) }),
    }),
  } as unknown as SupabaseClient;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.credential.mockResolvedValue("tg-token");
  mocks.telegram.mockResolvedValue({ result: { username: "Ceyobot" } });
  mocks.adminInsert.mockResolvedValue({ error: null });
  mocks.adminDelete.mockResolvedValue({ error: null });
});

describe("createTelegramPairing", () => {
  it("returns a t.me deep link with a 64-hex code", async () => {
    const out = await createTelegramPairing(fakeDb({ id: "b1", name: "Dev" }), "u1", "b1");
    expect(out.url).toMatch(/^https:\/\/t\.me\/Ceyobot\?start=[a-f0-9]{64}$/);
    expect(out.name).toBe("Dev");
    expect(new Date(out.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(mocks.adminInsert).toHaveBeenCalledTimes(1);
    const row = mocks.adminInsert.mock.calls[0][0] as Record<string, unknown>;
    expect(row.platform).toBe("telegram");
    expect(row.user_id).toBe("u1");
    expect(row.bot_id).toBe("b1");
    expect(typeof row.token_hash).toBe("string");
  });

  it("throws when the bot is missing or the lookup fails", async () => {
    await expect(createTelegramPairing(fakeDb(null), "u1", "b1")).rejects.toThrow("Bot unavailable");
    await expect(createTelegramPairing(fakeDb({ id: "b1" }, new Error("db down")), "u1", "b1")).rejects.toThrow("Bot unavailable");
  });

  it("throws when the Telegram channel is not configured", async () => {
    mocks.credential.mockResolvedValueOnce(null);
    await expect(createTelegramPairing(fakeDb({ id: "b1", name: "Dev" }), "u1", "b1")).rejects.toThrow("Telegram channel is not configured");
  });

  it("throws when Telegram reports no username", async () => {
    mocks.telegram.mockResolvedValueOnce({ result: {} });
    await expect(createTelegramPairing(fakeDb({ id: "b1", name: "Dev" }), "u1", "b1")).rejects.toThrow("Telegram bot unavailable");
    mocks.telegram.mockResolvedValueOnce({ result: { username: "bad name!" } });
    await expect(createTelegramPairing(fakeDb({ id: "b1", name: "Dev" }), "u1", "b1")).rejects.toThrow("Telegram bot unavailable");
  });

  it("throws when the pairing cannot be stored", async () => {
    mocks.adminInsert.mockResolvedValueOnce({ error: { message: "db down" } });
    await expect(createTelegramPairing(fakeDb({ id: "b1", name: "Dev" }), "u1", "b1")).rejects.toThrow("Could not create connection link");
  });
});

describe("createChannelCode", () => {
  it("returns a short code for telegram with the bot handle", async () => {
    const out = await createChannelCode(fakeDb({ id: "b1", name: "Dev" }), "u1", "b1", "telegram");
    expect(out.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$/);
    expect(out.bot).toBe("Dev");
    expect(out.sendTo).toBe("@Ceyobot");
    expect(out.link).toBe("https://t.me/Ceyobot");
    expect(out.expiresInSeconds).toBe(60);
  });

  it("returns the X handle for xchat without calling Telegram", async () => {
    const out = await createChannelCode(fakeDb({ id: "b1", name: "Dev" }), "u1", "b1", "xchat");
    expect(out.sendTo).toBe("@Ceyobot");
    expect(out.link).toBe("https://x.com/Ceyobot");
    expect(mocks.telegram).not.toHaveBeenCalled();
  });

  it("falls back to the X link when Telegram has no username", async () => {
    mocks.telegram.mockResolvedValueOnce({ result: {} });
    const out = await createChannelCode(fakeDb({ id: "b1", name: "Dev" }), "u1", "b1", "telegram");
    expect(out.sendTo).toBe("");
    expect(out.link).toBe("https://x.com/Ceyobot");
  });

  it("throws when the bot is missing", async () => {
    await expect(createChannelCode(fakeDb(null), "u1", "b1", "telegram")).rejects.toThrow("Bot unavailable");
  });

  it("throws when the code cannot be stored", async () => {
    mocks.adminInsert.mockResolvedValueOnce({ error: { message: "db down" } });
    await expect(createChannelCode(fakeDb({ id: "b1", name: "Dev" }), "u1", "b1", "telegram")).rejects.toThrow("Could not create code");
  });
});
