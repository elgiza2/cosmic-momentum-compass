// @vitest-environment node
/**
 * Phase 4 acceptance tests:
 * - signed voice turn with a tool: result saved in chat + spoken sentences
 * - forged signature / forged identity rejected
 * - instant ready-made greeting (no LLM) in the user's language
 * - native voice catalogue for every product language, no cross-language fall
 * - speech cleaning (links/markdown/lists never spoken)
 * - call minutes + estimated cost metering
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  SpeechSentenceStream,
  callGreeting,
  cleanForSpeech,
  estimateVoiceCostUsd,
  splitSpeechSentences,
} from "./session";
import { NATIVE_VOICES, defaultNativeVoice, resolveCallVoice } from "./catalogue";
import { voiceTurnHeaders, verifyVoiceTurn, signVoiceTurn } from "./voiceTurnSign";
import { APP_LANGUAGES } from "@/lib/i18n/bundledLocales";

const USER = "123e4567-e89b-12d3-a456-426614174003";
const BOT = "123e4567-e89b-12d3-a456-426614174001";
const CONV = "123e4567-e89b-12d3-a456-426614174002";
const CALL = "123e4567-e89b-12d3-a456-426614174004";
const SECRET = "test-signing-secret";

/** Minimal in-memory Supabase-style fake recording every write. */
function makeFakeDb() {
  const tables: Record<string, any[]> = {
    conversations: [{ id: CONV, bot_id: BOT, group_id: null, user_id: USER }],
    messages: [],
    bot_group_members: [],
    bot_groups: [],
    voice_call_sessions: [],
  };
  const from = (table: string) => {
    const rows = tables[table] ?? (tables[table] = []);
    let filtered = [...rows];
    const q: any = {
      select: () => q,
      eq: (col: string, val: unknown) => { filtered = filtered.filter((r) => r[col] === val); return q; },
      gt: (col: string, val: unknown) => { filtered = filtered.filter((r) => r[col] > val); return q; },
      order: () => q,
      limit: (n: number) => { filtered = filtered.slice(0, n); return q; },
      contains: () => q,
      maybeSingle: async () => ({ data: filtered[0] ?? null, error: null }),
      upsert: async (row: any, opts?: { ignoreDuplicates?: boolean }) => {
        const existing = rows.find((r) => r.id === row.id);
        if (existing && opts?.ignoreDuplicates) return { error: null };
        if (existing) Object.assign(existing, row);
        else rows.push({ created_at: new Date().toISOString(), ...row });
        return { error: null };
      },
      insert: async (row: any) => { rows.push({ created_at: new Date().toISOString(), ...row }); return { error: null }; },
      update: (patch: any) => ({
        eq: () => ({ eq: () => ({ contains: async () => ({ error: null }) }), contains: async () => ({ error: null }) }),
        ...Object.fromEntries([]),
        then: undefined,
        // update(...).eq().eq() awaited directly in some paths
        [Symbol.toPrimitive]: undefined,
        _patch: patch,
        _apply: () => { for (const r of filtered) Object.assign(r, patch); },
      }),
      then: (res: any, rej: any) => Promise.resolve({ data: filtered, error: null }).then(res, rej),
    };
    // update chain: apply patch when awaited through eq().eq()
    const origUpdate = q.update;
    q.update = (patch: any) => {
      const chain: any = {
        eq: () => chain,
        contains: async () => { for (const r of filtered) Object.assign(r, patch); return { error: null }; },
        then: (res: any, rej: any) => { for (const r of filtered) Object.assign(r, patch); return Promise.resolve({ error: null }).then(res, rej); },
      };
      return chain;
    };
    void origUpdate;
    return q;
  };
  return { tables, from, auth: { admin: { getUserById: async () => ({ data: { user: { app_metadata: {} } } }) } } };
}

const fake = vi.hoisted(() => ({ db: null as any, finalized: [] as any[] }));

vi.mock("@/integrations/supabase/client.server", () => ({
  get supabaseAdmin() { return fake.db; },
}));
vi.mock("@/lib/ceyo/chatTurn.server", () => ({
  VOICE_CALL_GUIDANCE: "\nvoice guidance",
  MemoryUnavailableError: class extends Error {},
  loadChatTurnContext: async () => ({
    conv: { id: CONV, bot_id: BOT, group_id: null },
    bot: { id: BOT, name: "Sam", instructions: "", look: {} },
    profile: null,
    rows: [],
    cursor: new Date(0).toISOString(),
    history: [{ role: "user", content: "ابحث لي عن الطقس" }],
    contextCheckpoint: { onSave: async () => {} },
    primary: true,
    latestUser: { role: "user", content: "ابحث لي عن الطقس" },
    voiceGuidance: "",
    system: "system",
    alreadyRunning: false,
  }),
  buildChatTools: async () => [],
  registerChatTurnTask: async () => ({ registry: null, control: { handled: false }, trackedTask: { registered: false } }),
  runGroupChatTurn: async () => { throw new Error("not a group"); },
  finalizeChatTurn: async (input: any) => {
    fake.finalized.push(input);
    await fake.db.from("messages").upsert({
      id: input.rid, conversation_id: input.conv.id, user_id: input.userId,
      bot_id: input.conv.bot_id, role: "assistant", content: input.text,
      metadata: { events: input.events.filter((e: any) => e.type.startsWith("agent.tool")), ...input.extraMetadata },
    }, { onConflict: "id" });
    return { waiting: false, waitingDetail: "", bgHandoff: false };
  },
}));
vi.mock("@/lib/ceyo/agentLoop.server", () => ({
  runAgentLoop: async (_system: string, _history: unknown, emit: (e: any) => void) => {
    emit({ id: "t1", type: "agent.tool_result", part: { tool_name: "web_search", result: "sunny" } });
    emit({ id: "m1", type: "agent.message", parts: [{ type: "text", text: "الطقس النهاردة **مشمس** ودرجة الحرارة 25. ", stream_id: "s1-t" }] });
    emit({ id: "m2", type: "agent.message", parts: [{ type: "text", text: "التفاصيل هنا https://example.com/weather وبطاقة في الشات.", stream_id: "s1-t" }] });
    return "الطقس النهاردة **مشمس** ودرجة الحرارة 25. التفاصيل هنا https://example.com/weather وبطاقة في الشات.";
  },
}));

import { handleVoiceTurn } from "./voiceTurn.server";

function signedRequest(body: unknown, secret = SECRET) {
  const raw = JSON.stringify(body);
  return new Request("https://x/api/voice-turn", {
    method: "POST",
    headers: voiceTurnHeaders(secret, raw),
    body: raw,
  });
}
const identity = { callId: CALL, userId: USER, botId: BOT, conversationId: CONV, groupId: null, language: "ar" };

beforeEach(() => {
  process.env.CEYO_VOICE_TURN_SECRET = SECRET;
  fake.db = makeFakeDb();
  fake.finalized = [];
});

describe("signed voice turn endpoint", () => {
  it("tool turn: user words + result saved in chat, cleaned sentences spoken", async () => {
    const res = await handleVoiceTurn(signedRequest({
      kind: "turn", ...identity, turnId: "turn-0001-abcd", transcript: "ابحث لي عن الطقس",
    }));
    expect(res.status).toBe(200);
    const lines = (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
    const sentences = lines.filter((l) => l.type === "sentence").map((l) => l.text);
    const final = lines.find((l) => l.type === "final");
    // Spoken: cleaned, no markdown, no URL read aloud.
    expect(sentences.join(" ")).toContain("مشمس");
    expect(sentences.join(" ")).not.toContain("**");
    expect(sentences.join(" ")).not.toContain("https://");
    expect(final.conversationId).toBe(CONV);
    // Saved in the same conversation: user turn + assistant result with tool events.
    const messages = fake.db.tables.messages;
    const user = messages.find((m: any) => m.role === "user");
    const assistant = messages.find((m: any) => m.role === "assistant" && m.content.includes("مشمس"));
    expect(user.content).toBe("ابحث لي عن الطقس");
    expect(user.metadata).toMatchObject({ voiceOrigin: "call", callId: CALL });
    expect(assistant).toBeTruthy();
    expect(assistant.metadata.events).toHaveLength(1);
    expect(assistant.metadata.voiceOrigin).toBe("call");
  });

  it("replaying the same turnId does not duplicate messages", async () => {
    const body = { kind: "turn", ...identity, turnId: "turn-0002-abcd", transcript: "ابحث لي عن الطقس" };
    await (await handleVoiceTurn(signedRequest(body))).text();
    const count = fake.db.tables.messages.length;
    const res = await handleVoiceTurn(signedRequest(body));
    const lines = (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
    expect(lines.find((l) => l.type === "final")?.replay).toBe(true);
    expect(fake.db.tables.messages.length).toBe(count);
  });

  it("rejects a forged signature", async () => {
    const res = await handleVoiceTurn(signedRequest(
      { kind: "turn", ...identity, turnId: "turn-0003-abcd", transcript: "hi" },
      "wrong-secret",
    ));
    expect(res.status).toBe(401);
    expect(fake.db.tables.messages).toHaveLength(0);
  });

  it("rejects a forged identity (bot not in conversation / wrong user)", async () => {
    const otherBot = "123e4567-e89b-12d3-a456-426614174099";
    const res = await handleVoiceTurn(signedRequest({
      kind: "turn", ...identity, botId: otherBot, turnId: "turn-0004-abcd", transcript: "hi",
    }));
    expect(res.status).toBe(403);
    const res2 = await handleVoiceTurn(signedRequest({
      kind: "turn", ...identity, userId: otherBot, turnId: "turn-0005-abcd", transcript: "hi",
    }));
    expect(res2.status).toBe(403);
    expect(fake.db.tables.messages).toHaveLength(0);
  });

  it("greeting persists once in the conversation", async () => {
    const body = { kind: "greeting", ...identity, text: callGreeting("ar") };
    expect((await handleVoiceTurn(signedRequest(body))).status).toBe(200);
    expect((await handleVoiceTurn(signedRequest(body))).status).toBe(200);
    const greetings = fake.db.tables.messages.filter((m: any) => m.metadata?.greeting);
    expect(greetings).toHaveLength(1);
  });

  it("end kind records minutes and estimated cost", async () => {
    const res = await handleVoiceTurn(signedRequest({
      kind: "end", ...identity, durationSeconds: 600, turns: 12, ttsChars: 4000, sttSeconds: 600,
    }));
    const body = await res.json();
    expect(body.minutes).toBe(10);
    expect(body.estCostUsd).toBe(estimateVoiceCostUsd(600));
    expect(body.recorded).toBe(true);
    expect(fake.db.tables.voice_call_sessions).toHaveLength(1);
    expect(fake.db.tables.voice_call_sessions[0]).toMatchObject({ duration_seconds: 600, turns: 12 });
  });
});

describe("HMAC signing", () => {
  it("verifies fresh signatures and rejects stale/forged ones", () => {
    const now = Date.now();
    const sig = signVoiceTurn(SECRET, "body", now);
    expect(verifyVoiceTurn(SECRET, "body", String(now), sig, now)).toBe(true);
    expect(verifyVoiceTurn(SECRET, "tampered", String(now), sig, now)).toBe(false);
    expect(verifyVoiceTurn(SECRET, "body", String(now - 10 * 60_000), signVoiceTurn(SECRET, "body", now - 10 * 60_000), now)).toBe(false);
    expect(verifyVoiceTurn("", "body", String(now), sig, now)).toBe(false);
  });
});

describe("native voice catalogue (all product languages)", () => {
  it("every product language has a native/default voice in its own language", () => {
    for (const [code] of APP_LANGUAGES) {
      const voice = defaultNativeVoice(code);
      expect(voice, `missing voice for ${code}`).toBeTruthy();
      const base = code.split("-")[0];
      expect(voice!.language.split("-")[0]).toBe(base);
    }
  });

  it("Arabic defaults to Maryam with Huda/Nour/Youssef/Omar available", () => {
    const ar = NATIVE_VOICES.filter((v) => v.language === "ar").map((v) => v.name);
    expect(ar[0]).toBe("Maryam");
    for (const name of ["Huda", "Nour", "Youssef", "Omar"]) expect(ar).toContain(name);
  });

  it("fa/sw are honest Inworld entries, never another language's voice", () => {
    for (const lang of ["fa", "sw"]) {
      const resolved = resolveCallVoice({ language: lang });
      expect(resolved.ttsModel).toBe("inworld/inworld-tts-2");
      expect(resolved.voiceId).toBe(`inworld:${lang}`);
    }
  });

  it("a stored voice from another language never speaks this language", () => {
    const french = NATIVE_VOICES.find((v) => v.language === "fr")!;
    const resolved = resolveCallVoice({ language: "ar", storedVoiceId: french.id, storedLanguage: "fr" });
    expect(resolved.voiceId).not.toBe(french.id);
    expect(defaultNativeVoice("ar")!.id).toBe(resolved.voiceId);
    // Same-language stored voice is honoured.
    const huda = NATIVE_VOICES.find((v) => v.name === "Huda")!;
    expect(resolveCallVoice({ language: "ar", storedVoiceId: huda.id }).voiceId).toBe(huda.id);
  });
});

describe("greeting + speech cleaning", () => {
  it("ready-made greeting exists for every product language (no LLM)", () => {
    for (const [code] of APP_LANGUAGES) {
      const greeting = callGreeting(code);
      expect(greeting.length, code).toBeGreaterThan(5);
    }
    expect(callGreeting("ar")).toContain("أهلًا");
    expect(callGreeting("ar", "طلبك وصل")).toContain("طلبك وصل");
  });

  it("cleanForSpeech strips links, markdown, lists, code and emoji", () => {
    const dirty = "## العنوان\n- أول نقطة **مهمة**\n- [رابط](https://x.com) و https://y.com\n```js\ncode()\n```\nتمام 🎉";
    const clean = cleanForSpeech(dirty);
    expect(clean).not.toContain("https://");
    expect(clean).not.toContain("**");
    expect(clean).not.toContain("code()");
    expect(clean).not.toContain("🎉");
    expect(clean).toContain("أول نقطة مهمة");
    expect(clean).toContain("رابط");
  });

  it("sentence stream emits complete sentences and swallows code fences", () => {
    const stream = new SpeechSentenceStream();
    expect(stream.push("أهلًا بيك. إز")).toEqual(["أهلًا بيك."]);
    expect(stream.push("يك النهاردة؟ ```js\nx()\n``` تمام")).toEqual(["إزيك النهاردة؟"]);
    expect(stream.flush()).toEqual(["تمام"]);
    expect(splitSpeechSentences("واحد. اتنين! تلاتة؟")).toEqual(["واحد.", "اتنين!", "تلاتة؟"]);
  });

  it("cost estimate scales with minutes", () => {
    expect(estimateVoiceCostUsd(0)).toBe(0);
    expect(estimateVoiceCostUsd(3600)).toBeGreaterThan(estimateVoiceCostUsd(600));
  });
});
