// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const livekitMock = vi.hoisted(() => ({
  creds: { url: "wss://livekit.example.com", apiKey: "key", apiSecret: "secret" } as { url: string; apiKey: string; apiSecret: string } | null,
  decode: vi.fn(() => ({ pcm: new Int16Array([0, 1, 2]), sampleRate: 16000 })),
  transcribe: vi.fn(async () => ({ text: "hello world", words: [{ text: "hello", start: 0, end: 0.5 }, { text: "world", start: 0.5, end: 1 }] })),
}));
vi.mock("@/lib/livekit/credentials.server", () => ({
  getLivekitCredentialsAsync: async () => livekitMock.creds,
}));
vi.mock("@/lib/livekit/speech.server", () => ({
  decodeWav: (...args: unknown[]) => livekitMock.decode(...args),
  transcribePcm: (...args: unknown[]) => livekitMock.transcribe(...args),
}));

import { transcribeWords } from "./wordTiming";
import type { Computer } from "./e2b.server";

function fakeComputer(runOutput: string, runOk = true) {
  const runs: string[] = [];
  return {
    run: async (script: string) => {
      runs.push(script);
      return { ok: runOk, output: runOutput };
    },
    runs,
  } as unknown as Computer & { runs: string[] };
}

const wavB64 = Buffer.from(new Uint8Array([1, 2, 3, 4])).toString("base64");

beforeEach(() => {
  vi.clearAllMocks();
  livekitMock.creds = { url: "wss://livekit.example.com", apiKey: "key", apiSecret: "secret" };
});

describe("transcribeWords", () => {
  it("rejects a non-HTTPS source", async () => {
    const computer = fakeComputer("");
    await expect(transcribeWords({ source: "http://example.com/a.mp3" }, computer)).rejects.toThrow();
  });

  it("throws when LiveKit is not configured", async () => {
    livekitMock.creds = null;
    const computer = fakeComputer("");
    await expect(transcribeWords({ source: "https://example.com/a.mp3" }, computer)).rejects.toThrow("Speech timing is not configured");
  });

  it("downloads, converts and transcribes the audio", async () => {
    const computer = fakeComputer(`log line\n${wavB64}`);
    const out = JSON.parse(await transcribeWords({ source: "https://example.com/a.mp3" }, computer));
    expect(out.transcript).toBe("hello world");
    expect(out.language).toBeNull();
    expect(out.captions).toHaveLength(1);
    expect(out.captions[0].text).toBe("hello world");
    expect(computer.runs[0]).toContain("https://example.com/a.mp3");
    expect(computer.runs[0]).toContain("ffmpeg");
    expect(computer.runs[0]).toContain("-ar\", \"16000\"");
    expect(out.instruction).toContain("measured timings");
    expect(livekitMock.transcribe).toHaveBeenCalledTimes(1);
  });

  it("throws when the computer step fails", async () => {
    const computer = fakeComputer("ffmpeg error", false);
    await expect(transcribeWords({ source: "https://example.com/a.mp3" }, computer)).rejects.toThrow("Speech timing failed");
  });

  it("throws when the wav is empty", async () => {
    const computer = fakeComputer("");
    await expect(transcribeWords({ source: "https://example.com/a.mp3" }, computer)).rejects.toThrow("Audio is longer than 60 seconds");
  });

  it("rejects a max_words_per_caption above 12", async () => {
    const computer = fakeComputer(wavB64);
    await expect(transcribeWords({ source: "https://example.com/a.mp3", max_words_per_caption: 13 }, computer)).rejects.toThrow();
  });
});
