// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const credMock = vi.hoisted(() => ({ token: "tg-token" as string | null }));
vi.mock("./credentials.server", () => ({
  channelCredential: vi.fn(async () => credMock.token),
  telegramBotToken: vi.fn(async () => credMock.token),
}));
const tgMock = vi.hoisted(() => ({
  request: vi.fn(async () => ({ result: { username: "ceyobot" } })),
}));
vi.mock("@/lib/keys/telegram.server", () => ({
  telegramRequest: (...args: unknown[]) => tgMock.request(...args),
}));
const adminDb = vi.hoisted(() => ({
  insertError: null as { message: string } | null,
  inserted: [] as { table: string; row: unknown }[],
  deleted: [] as { table: string }[],
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => ({
      insert: (row: unknown) => {
        adminDb.inserted.push({ table, row });
        return Promise.resolve({ error: adminDb.insertError });
      },
      delete: () => ({
        eq: () => ({ eq: () => ({ lt: async () => { adminDb.deleted.push({ table }); return { error: null }; } }) }),
      }),
    }),
  },
}));

import { createChannelCode, createTelegramPairing } from "./pairing.server";
import type { SupabaseClient } from "@supabase/supabase-js";

function fakeDb(bot: Record<string, unknown> | null) {
  return {
    from: () => ({
      select: () => ({
        eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: bot, error: null }) }) }),
      }),
    }),
  } as unknown as SupabaseClient;
}

beforeEach(() => {
  vi.clearAllMocks();
  credMock.token = "tg-token";
  tgMock.request.mockResolvedValue({ result: { username: "ceyobot" } });
  adminDb.insertError = null;
  adminDb.inserted = [];
  adminDb.deleted = [];
});

describe("createTelegramPairing", () => {
  it("throws when the bot is unavailable", async () => {
    await expect(createTelegramPairing(fakeDb(null), "u1", "b1")).rejects.toThrow("Bot unavailable");
  });
  it("throws when the channel token is not configured", async () => {
    credMock.token = null;
    await expect(createTelegramPairing(fakeDb({ id: "b1", name: "My Bot" }), "u1", "b1")).rejects.toThrow("Telegram channel is not configured");
  });
  it("throws when Telegram has no username", async () => {
    tgMock.request.mockResolvedValueOnce({ result: {} });
    await expect(createTelegramPairing(fakeDb({ id: "b1", name: "My Bot" }), "u1", "b1")).rejects.toThrow("Telegram bot unavailable");
  });
  it("returns a t.me deep link with a 64-hex code and 10-minute expiry", async () => {
    const before = Date.now();
    const res = await createTelegramPairing(fakeDb({ id: "b1", name: "My Bot" }), "u1", "b1");
    expect(res.url).toMatch(/^https:\/\/t\.me\/ceyobot\?start=[0-9a-f]{64}$/);
    expect(res.name).toBe("My Bot");
    const expires = Date.parse(res.expiresAt);
    expect(expires).toBeGreaterThanOrEqual(before + 10 * 60_000 - 1000);
    expect(expires).toBeLessThanOrEqual(before + 10 * 60_000 + 1000);
    const stored = adminDb.inserted.find((i) => i.table === "channel_pairings");
    expect(stored?.row).toMatchObject({ platform: "telegram", user_id: "u1", bot_id: "b1" });
    expect(typeof (stored?.row as Record<string, unknown>).token_hash).toBe("string");
  });
  it("throws when the pairing cannot be stored", async () => {
    adminDb.insertError = { message: "db down" };
    await expect(createTelegramPairing(fakeDb({ id: "b1", name: "My Bot" }), "u1", "b1")).rejects.toThrow("Could not create connection link");
  });
});

describe("createChannelCode", () => {
  it("throws when the bot is unavailable", async () => {
    await expect(createChannelCode(fakeDb(null), "u1", "b1", "telegram")).rejects.toThrow("Bot unavailable");
  });
  it("creates a telegram code with a t.me link", async () => {
    const res = await createChannelCode(fakeDb({ id: "b1", name: "My Bot" }), "u1", "b1", "telegram");
    expect(res.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$/);
    expect(res.bot).toBe("My Bot");
    expect(res.sendTo).toBe("@ceyobot");
    expect(res.link).toBe("https://t.me/ceyobot");
    expect(res.expiresInSeconds).toBe(60);
    expect(adminDb.deleted).toHaveLength(1);
  });
  it("creates an xchat code pointing at @Ceyobot on x.com", async () => {
    const res = await createChannelCode(fakeDb({ id: "b1", name: "My Bot" }), "u1", "b1", "xchat");
    expect(res.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$/);
    expect(res.sendTo).toBe("@Ceyobot");
    expect(res.link).toBe("https://x.com/Ceyobot");
    expect(res.expiresInSeconds).toBe(60);
  });
  it("throws when the code cannot be stored", async () => {
    adminDb.insertError = { message: "db down" };
    await expect(createChannelCode(fakeDb({ id: "b1", name: "My Bot" }), "u1", "b1", "xchat")).rejects.toThrow("Could not create code");
  });
});
