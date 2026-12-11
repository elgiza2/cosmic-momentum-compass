// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const livekitMock = vi.hoisted(() => ({
  creds: { url: "wss://x", apiKey: "k", apiSecret: "s" } as { url: string; apiKey: string; apiSecret: string } | null,
  decode: vi.fn(),
  transcribe: vi.fn(),
}));
vi.mock("@/lib/livekit/credentials.server", () => ({
  getLivekitCredentialsAsync: async () => livekitMock.creds,
  LIVEKIT_NOT_CONFIGURED: "Speech-to-text is not configured (LiveKit key missing).",
}));
vi.mock("@/lib/livekit/speech.server", () => ({
  decodeWav: (...args: unknown[]) => livekitMock.decode(...args),
  transcribePcm: (...args: unknown[]) => livekitMock.transcribe(...args),
}));

import { transcribeAudio } from "./transcribeCore";

function wavBlob(size = 100) {
  return new Blob([new Uint8Array(size)], { type: "audio/wav" });
}

beforeEach(() => {
  vi.clearAllMocks();
  livekitMock.creds = { url: "wss://x", apiKey: "k", apiSecret: "s" };
  livekitMock.decode.mockReturnValue({ pcm: new Int16Array([1, 2]), sampleRate: 16000 });
  livekitMock.transcribe.mockResolvedValue({ text: "hello world", words: [] });
});

describe("transcribeAudio", () => {
  it("rejects an empty blob", async () => {
    expect(await transcribeAudio(new Blob([]))).toEqual({ status: 400, body: { text: "", error: "Empty audio" } });
  });

  it("reports 503 when LiveKit is not configured", async () => {
    livekitMock.creds = null;
    expect(await transcribeAudio(wavBlob())).toEqual({ status: 503, body: { text: "", error: "Speech-to-text is not configured" } });
  });

  it("returns 400 for a blob that is not a WAV", async () => {
    livekitMock.decode.mockImplementationOnce(() => { throw new Error("bad wav"); });
    expect(await transcribeAudio(wavBlob())).toEqual({ status: 400, body: { text: "", error: "Upload a WAV recording." } });
  });

  it("returns the transcript on success", async () => {
    expect(await transcribeAudio(wavBlob(), { language: "ar" })).toEqual({ status: 200, body: { text: "hello world" } });
    expect(livekitMock.transcribe).toHaveBeenCalledTimes(1);
  });

  it("maps a LiveKit-not-configured error to 503", async () => {
    livekitMock.transcribe.mockRejectedValueOnce(new Error("Speech-to-text is not configured (LiveKit key missing)."));
    expect(await transcribeAudio(wavBlob())).toEqual({ status: 503, body: { text: "", error: "Speech-to-text is not configured" } });
  });

  it("maps other transcription failures to 502", async () => {
    livekitMock.transcribe.mockRejectedValueOnce(new Error("stt timeout"));
    expect(await transcribeAudio(wavBlob())).toEqual({ status: 502, body: { text: "", error: "stt timeout" } });
  });

  it("truncates long error messages to 300 chars", async () => {
    livekitMock.transcribe.mockRejectedValueOnce(new Error("x".repeat(500)));
    const res = await transcribeAudio(wavBlob());
    expect(res.status).toBe(502);
    expect(res.body.error?.length).toBe(300);
  });
});
