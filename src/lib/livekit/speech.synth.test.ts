// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { LIVEKIT_TTS_UNAVAILABLE, decodeWav, synthesizeSpeech } from "./speech.server";

const CREDS = { url: "wss://x.cloud", apiKey: "APkey", apiSecret: "secret" };

function fakeTts(items: { data: number[]; sampleRate?: number; transcripts?: { text: string; startTime?: number; endTime?: number }[] }[]) {
  const closed: { called: boolean } = { called: false };
  const calls: unknown[] = [];
  return {
    calls,
    closed,
    plugin: {
      synthesize: (_text: string) => (async function* () {
        for (const item of items) {
          yield { frame: { sampleRate: item.sampleRate ?? 24000, data: new Int16Array(item.data) }, timedTranscripts: item.transcripts ?? [] };
        }
      })(),
      close: async () => { closed.called = true; },
    },
  };
}

describe("synthesizeSpeech", () => {
  it("encodes the streamed frames as a WAV at the stream sample rate", async () => {
    const tts = fakeTts([{ data: [100, -100, 200] }, { data: [0, 50] }]);
    const out = await synthesizeSpeech(CREDS, { text: "hello", voiceId: "v1", language: "en" }, {
      createTts: (opts) => { tts.calls.push(opts); return tts.plugin as never; },
    });
    expect(out.sampleRate).toBe(24000);
    expect(out.durationSeconds).toBeCloseTo(5 / 24000, 10);
    expect(Array.from(decodeWav(out.wav).pcm)).toEqual([100, -100, 200, 0, 50]);
    expect(tts.closed.called).toBe(true);
  });

  it("passes model, voice, language and options to the TTS factory", async () => {
    const tts = fakeTts([{ data: [1] }]);
    await synthesizeSpeech(CREDS, { text: "hi", voiceId: "voice-9", language: "ar", speed: 1.2, emotion: "warm", timestamps: true }, {
      createTts: (opts) => { tts.calls.push(opts); return tts.plugin as never; },
    });
    expect(tts.calls).toEqual([{
      model: "cartesia/sonic-3.6",
      voice: "voice-9",
      language: "ar",
      modelOptions: { add_timestamps: true, speed: 1.2, emotion: "warm" },
    }]);
  });

  it("sends no model options when none are given", async () => {
    const tts = fakeTts([{ data: [1] }]);
    await synthesizeSpeech(CREDS, { text: "hi", voiceId: "v", language: "en" }, {
      createTts: (opts) => { tts.calls.push(opts); return tts.plugin as never; },
    });
    expect(tts.calls[0]).toMatchObject({ modelOptions: {} });
  });

  it("collects word timings, sorted and deduplicated", async () => {
    const tts = fakeTts([
      { data: [1], transcripts: [{ text: "world", startTime: 0.5, endTime: 0.9 }, { text: "hello", startTime: 0, endTime: 0.4 }] },
      { data: [2], transcripts: [{ text: "world", startTime: 0.5, endTime: 0.9 }] },
    ]);
    const out = await synthesizeSpeech(CREDS, { text: "hello world", voiceId: "v", language: "en" }, {
      createTts: () => tts.plugin as never,
    });
    expect(out.words).toEqual([
      { text: "hello", start: 0, end: 0.4 },
      { text: "world", start: 0.5, end: 0.9 },
    ]);
  });

  it("defaults missing word times to zero", async () => {
    const tts = fakeTts([{ data: [1], transcripts: [{ text: "hey" }] }]);
    const out = await synthesizeSpeech(CREDS, { text: "hey", voiceId: "v", language: "en" }, {
      createTts: () => tts.plugin as never,
    });
    expect(out.words).toEqual([{ text: "hey", start: 0, end: 0 }]);
  });

  it("throws when the stream produces no audio", async () => {
    const tts = fakeTts([]);
    await expect(synthesizeSpeech(CREDS, { text: "hi", voiceId: "v", language: "en" }, {
      createTts: () => tts.plugin as never,
    })).rejects.toThrow(LIVEKIT_TTS_UNAVAILABLE);
    expect(tts.closed.called).toBe(true);
  });

  it("throws when the stream produces only empty frames", async () => {
    const tts = fakeTts([{ data: [] }, { data: [] }]);
    await expect(synthesizeSpeech(CREDS, { text: "hi", voiceId: "v", language: "en" }, {
      createTts: () => tts.plugin as never,
    })).rejects.toThrow(LIVEKIT_TTS_UNAVAILABLE);
  });

  it("uses the last frame sample rate when it changes", async () => {
    const tts = fakeTts([
      { data: [1, 2], sampleRate: 16000 },
      { data: [3], sampleRate: 24000 },
    ]);
    const out = await synthesizeSpeech(CREDS, { text: "hi", voiceId: "v", language: "en" }, {
      createTts: () => tts.plugin as never,
    });
    expect(out.sampleRate).toBe(24000);
    expect(out.durationSeconds).toBeCloseTo(3 / 24000, 10);
  });

  it("still closes the plugin when synthesis throws", async () => {
    const tts = fakeTts([{ data: [1] }]);
    const failing = {
      synthesize: () => (async function* () { throw new Error("tts boom"); })(),
      close: async () => { tts.closed.called = true; },
    };
    await expect(synthesizeSpeech(CREDS, { text: "hi", voiceId: "v", language: "en" }, {
      createTts: () => failing as never,
    })).rejects.toThrow("tts boom");
    expect(tts.closed.called).toBe(true);
  });
});
