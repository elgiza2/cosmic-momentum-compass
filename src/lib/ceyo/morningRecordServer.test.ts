import { describe, expect, it } from "vitest";
import {
  deliverMorningRecord, type MorningBotRow, type MorningDeps, type MorningMessageRow,
} from "./morningRecord.server";
import type { MorningContent, MorningLastDelivery, MorningSettings } from "./morningRecord";

/** In-memory simulation of the whole delivery path (acceptance harness). */
function harness(over: {
  settings?: Partial<MorningSettings> | null;
  content?: MorningContent;
  notes?: string[];
  ttsFails?: boolean;
  voiceOn?: boolean;
  now?: string;
} = {}) {
  const messages = new Map<string, MorningMessageRow & { conversationId: string }>();
  const deliveries: Record<string, unknown>[] = [];
  const pushes: string[] = [];
  let synthCalls = 0;
  const settings: MorningSettings | null = over.settings === null ? null : {
    enabled: true, localTime: "08:00", timeZone: "Africa/Cairo",
    sources: { calendar: true, tasks: true, email: true, news: false, weather: false },
    city: "", newsQuery: "", language: "ar", ...(over.settings ?? {}),
  };
  const bot: MorningBotRow = {
    id: "bot-1", owner_id: "user-1", name: "سيو",
    look: settings ? { morningRecord: settings } : {},
  };
  const deps: MorningDeps = {
    now: () => new Date(over.now ?? "2026-12-12T06:05:00Z"), // 08:05 Cairo
    conversationFor: async () => "conv-1",
    existingMessage: async (id) => messages.get(id) ?? null,
    insertMessage: async (row) => {
      if (messages.has(row.id)) return false;
      messages.set(row.id, {
        id: row.id, content: row.content, metadata: row.metadata,
        conversationId: row.conversationId, created_at: new Date().toISOString(),
      });
      return true;
    },
    updateMessage: async (id, content, metadata) => {
      const row = messages.get(id)!;
      row.content = content;
      row.metadata = metadata;
    },
    collect: async () => ({
      content: over.content ?? {
        calendar: [{ title: "اجتماع الفريق", detail: "10:00 ص" }],
        tasks: [{ title: "تقرير المبيعات", detail: "شغالة" }],
        email: [{ title: "فاتورة الاستضافة" }],
        news: null, weather: null,
      },
      notes: over.notes ?? [],
    }),
    synthesize: async (_bot, _settings, messageId, spoken) => {
      synthCalls += 1;
      if (over.ttsFails) throw new Error("LiveKit unavailable");
      return { audioPath: `user-1/morning/${messageId}.wav`, ttsChars: spoken.length, durationSeconds: 21 };
    },
    voiceEnabled: () => over.voiceOn !== false,
    saveLastDelivery: async (_bot, last: MorningLastDelivery) => {
      (bot.look as Record<string, any>).morningRecord = {
        ...((bot.look as Record<string, any>).morningRecord ?? {}), lastDelivery: last,
      };
    },
    logDelivery: async (row) => { deliveries.push(row); },
    push: async (_bot, text) => { pushes.push(text); },
    messageIdFor: (key) => `msg:${key}`,
  };
  return { bot, deps, messages, deliveries, pushes, synthCalls: () => synthCalls };
}

describe("morning record delivery (simulated acceptance)", () => {
  it("enabled near the time: one voice record + correct summary in the chat", async () => {
    const h = harness();
    const out = await deliverMorningRecord(h.deps, h.bot);
    expect(out).toMatchObject({ status: "sent", voice: "ready", localDate: "2026-12-12" });
    expect(h.messages.size).toBe(1);
    const [msg] = [...h.messages.values()];
    expect(msg.conversationId).toBe("conv-1");
    expect(msg.content).toContain("اجتماع الفريق");
    expect(msg.content).toContain("تقرير المبيعات");
    const meta = (msg.metadata as any).morningRecord;
    expect(meta.status).toBe("ready");
    expect(meta.audioPath).toContain("user-1/morning/");
    expect(meta.ttsChars).toBeGreaterThan(50);
    expect(meta.spokenText).toContain("صباح الخير");
    expect(h.pushes).toHaveLength(1);
    expect(h.deliveries[0]).toMatchObject({ status: "ready", local_date: "2026-12-12" });
  });

  it("restart / double tick never duplicates the same local day", async () => {
    const h = harness();
    await deliverMorningRecord(h.deps, h.bot);
    const again = await deliverMorningRecord(h.deps, h.bot);
    expect(again.status).toBe("already");
    expect(h.messages.size).toBe(1);
    expect(h.synthCalls()).toBe(1);
    expect(h.pushes).toHaveLength(1);
  });

  it("not enabled = no message, no voice, no push", async () => {
    const h = harness({ settings: { enabled: false } });
    const out = await deliverMorningRecord(h.deps, h.bot);
    expect(out).toMatchObject({ status: "skipped", reason: "disabled" });
    expect(h.messages.size).toBe(0);
    expect(h.synthCalls()).toBe(0);
    const never = harness({ settings: null });
    expect((await deliverMorningRecord(never.deps, never.bot)).status).toBe("skipped");
    expect(never.messages.size).toBe(0);
  });

  it("turning it off prevents the next day", async () => {
    const h = harness();
    await deliverMorningRecord(h.deps, h.bot);
    (h.bot.look as any).morningRecord.enabled = false;
    h.deps.now = () => new Date("2026-12-13T06:05:00Z");
    const out = await deliverMorningRecord(h.deps, h.bot);
    expect(out.status).toBe("skipped");
    expect(h.messages.size).toBe(1); // only yesterday's
  });

  it("next local day sends a fresh record", async () => {
    const h = harness();
    await deliverMorningRecord(h.deps, h.bot);
    h.deps.now = () => new Date("2026-12-13T06:05:00Z");
    const out = await deliverMorningRecord(h.deps, h.bot);
    expect(out).toMatchObject({ status: "sent", localDate: "2026-12-13" });
    expect(h.messages.size).toBe(2);
  });

  it("disconnected source is noted, never invented", async () => {
    const h = harness({
      content: {
        calendar: null, email: null, news: null, weather: null,
        tasks: [{ title: "مهمة واحدة", detail: "شغالة" }],
      },
      notes: ["calendar:not_connected", "email:permission_ask"],
    });
    const out = await deliverMorningRecord(h.deps, h.bot);
    expect(out.status).toBe("sent");
    const [msg] = [...h.messages.values()];
    expect(msg.content).toContain("مهمة واحدة");
    expect(msg.content).toContain("مش متصل");
    expect(msg.content).toContain("اسألني");
    const meta = (msg.metadata as any).morningRecord;
    expect(meta.spokenText).not.toContain("بريد");
    expect(meta.sources).toEqual(["tasks"]);
  });

  it("TTS failure still delivers the text with a clear note; retry upgrades in place", async () => {
    const h = harness({ ttsFails: true });
    const out = await deliverMorningRecord(h.deps, h.bot);
    expect(out).toMatchObject({ status: "sent", voice: "text_only" });
    const [msg] = [...h.messages.values()];
    expect(msg.content).toContain("اجتماع الفريق");
    expect(msg.content).toContain("الصوت ما اتولدش");
    expect((msg.metadata as any).morningRecord.status).toBe("text_only");
    // Voice recovers: next tick retries the SAME message, no duplicate.
    h.deps.synthesize = async (_b, _s, messageId, spoken) => ({
      audioPath: `user-1/morning/${messageId}.wav`, ttsChars: spoken.length, durationSeconds: 20,
    });
    const retry = await deliverMorningRecord(h.deps, h.bot);
    expect(retry).toMatchObject({ status: "sent", voice: "ready" });
    expect(h.messages.size).toBe(1);
    expect(msg.content).not.toContain("الصوت ما اتولدش");
    expect((msg.metadata as any).morningRecord.status).toBe("ready");
  });

  it("voice kill switch = text-only record, honestly noted", async () => {
    const h = harness({ voiceOn: false });
    const out = await deliverMorningRecord(h.deps, h.bot);
    expect(out).toMatchObject({ status: "sent", voice: "text_only" });
    expect(h.synthCalls()).toBe(0);
    const [msg] = [...h.messages.values()];
    expect(msg.content).toContain("الصوت ما اتولدش");
  });

  it("before the chosen time nothing sends; a test send works once per day", async () => {
    const h = harness({ now: "2026-12-12T04:00:00Z" }); // 06:00 Cairo
    expect(await deliverMorningRecord(h.deps, h.bot))
      .toMatchObject({ status: "skipped", reason: "before_time" });
    expect(h.messages.size).toBe(0);
    const test = await deliverMorningRecord(h.deps, h.bot, { test: true });
    expect(test.status).toBe("sent");
    const testAgain = await deliverMorningRecord(h.deps, h.bot, { test: true });
    expect(testAgain.status).toBe("already");
    // The real 08:00 record is still its own message.
    h.deps.now = () => new Date("2026-12-12T06:05:00Z");
    expect((await deliverMorningRecord(h.deps, h.bot)).status).toBe("sent");
    expect(h.messages.size).toBe(2);
  });

  it("empty day sends a short honest record", async () => {
    const h = harness({
      content: { calendar: [], tasks: [], email: [], news: null, weather: null },
    });
    const out = await deliverMorningRecord(h.deps, h.bot);
    expect(out.status).toBe("sent");
    const [msg] = [...h.messages.values()];
    expect(msg.content).toContain("مفيش مواعيد");
  });
});
