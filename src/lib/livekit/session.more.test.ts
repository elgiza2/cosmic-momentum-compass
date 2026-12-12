// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  buildCallInstructions,
  chatMessageText,
  LIVEKIT_AGENT_NAME,
  LIVEKIT_DEFAULT_VOICE_ID,
  LIVEKIT_LLM_FALLBACK_MODEL,
  LIVEKIT_LLM_MODEL,
  LIVEKIT_STT_LANGUAGE,
  LIVEKIT_STT_MODEL,
  LIVEKIT_TTS_FALLBACK_MODEL,
  LIVEKIT_TTS_MODEL,
  parseDispatchMetadata,
  ttsModelForVoice,
} from "./session";

describe("LiveKit session constants", () => {
  it("pins the agent name and models", () => {
    expect(LIVEKIT_AGENT_NAME).toBe("ceyo-voice-agent");
    expect(LIVEKIT_STT_MODEL).toBe("deepgram/nova-3");
    expect(LIVEKIT_STT_LANGUAGE).toBe("multi");
    expect(LIVEKIT_LLM_MODEL).toBe("openai/gpt-4o-mini");
    expect(LIVEKIT_LLM_FALLBACK_MODEL).toBe("google/gemini-2.5-flash");
    expect(LIVEKIT_TTS_MODEL).toBe("cartesia/sonic-3.6");
    expect(LIVEKIT_TTS_FALLBACK_MODEL).toBe("inworld/inworld-tts-2");
    expect(LIVEKIT_DEFAULT_VOICE_ID).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("parseDispatchMetadata", () => {
  it("parses a full metadata payload", () => {
    const meta = parseDispatchMetadata(JSON.stringify({
      agentName: "Dev",
      agentPrompt: "Be helpful",
      reason: "follow-up",
      voiceId: "694f9389-aac1-45b6-b726-9d9369183238",
      language: "ar",
    }));
    expect(meta).toMatchObject({
      agentName: "Dev",
      agentPrompt: "Be helpful",
      reason: "follow-up",
      voiceId: "694f9389-aac1-45b6-b726-9d9369183238",
      language: "ar",
      ttsModel: "cartesia/sonic-3.6",
    });
  });

  it.each([
    ["", { agentName: "", agentPrompt: "", reason: "", voiceId: "", language: "en", userId: "", botId: "", conversationId: "", callId: "" }],
    ["not json", { agentName: "", agentPrompt: "", reason: "", voiceId: "", language: "en", userId: "", botId: "", conversationId: "", callId: "" }],
    ["null", { agentName: "", agentPrompt: "", reason: "", voiceId: "", language: "en", userId: "", botId: "", conversationId: "", callId: "" }],
    ["[]", { agentName: "", agentPrompt: "", reason: "", voiceId: "", language: "en", userId: "", botId: "", conversationId: "", callId: "" }],
    ['{"agentName": 42, "voiceId": null, "language": ""}', { agentName: "", agentPrompt: "", reason: "", voiceId: "", language: "en" }],
  ])("falls back to defaults for %j", (raw, expected) => {
    expect(parseDispatchMetadata(raw)).toMatchObject(expected);
  });

  it("keeps a whitespace-only voice id as given", () => {
    // str() keeps any string, so "  " is truthy and the default never applies.
    expect(parseDispatchMetadata('{"voiceId": "  "}').voiceId).toBe("  ");
  });

  it("keeps a non-default voice id and language", () => {
    const meta = parseDispatchMetadata('{"voiceId": "abc", "language": "fr"}');
    expect(meta.voiceId).toBe("abc");
    expect(meta.language).toBe("fr");
  });
});

describe("ttsModelForVoice", () => {
  it.each([
    ["694f9389-aac1-45b6-b726-9d9369183238", "cartesia/sonic-3.6:694f9389-aac1-45b6-b726-9d9369183238"],
    ["", `cartesia/sonic-3.6:${LIVEKIT_DEFAULT_VOICE_ID}`],
    ["   ", `cartesia/sonic-3.6:${LIVEKIT_DEFAULT_VOICE_ID}`],
  ])("maps %j -> %s", (id, expected) => {
    expect(ttsModelForVoice(id)).toBe(expected);
  });

  it("trims the voice id", () => {
    expect(ttsModelForVoice("  abc  ")).toBe("cartesia/sonic-3.6:abc");
  });
});

describe("buildCallInstructions", () => {
  const base = { agentName: "Dev", agentPrompt: "You are Dev.", reason: "", language: "en" };
  it("names the agent and includes its persona", () => {
    const out = buildCallInstructions(base);
    expect(out).toContain("You are Dev, talking with the user on a live phone call.");
    expect(out).toContain("Your persona and instructions:\nYou are Dev.");
  });

  it("uses a generic name when none is given", () => {
    expect(buildCallInstructions({ ...base, agentName: "" })).toContain("You are the assistant,");
  });

  it("asks for a short greeting when there is no call reason", () => {
    expect(buildCallInstructions(base)).toContain("The greeting was already spoken");
  });

  it("opens with the reason when the bot placed the call", () => {
    const out = buildCallInstructions({ ...base, reason: "Your report is ready" });
    expect(out).toContain("You placed this call yourself. Reason for calling: Your report is ready");
    expect(out).toContain("The greeting already said why");
  });

  it.each([
    ["ar", "Start in Egyptian Arabic"],
    ["ar-EG", "Start in Egyptian Arabic"],
    ["AR", "Start in Egyptian Arabic"],
    ["en", "Start in the user's language (en)"],
    ["fr", "Start in the user's language (fr)"],
    ["es", "Start in the user's language (es)"],
    ["", "Start in the user's language (en)"],
  ])("starts in the right language for %s", (language, snippet) => {
    expect(buildCallInstructions({ ...base, language })).toContain(snippet);
  });

  it("truncates a very long persona to 6000 chars", () => {
    const out = buildCallInstructions({ ...base, agentPrompt: "x".repeat(7000) });
    expect(out).toContain("x".repeat(6000));
    expect(out).not.toContain("x".repeat(6001));
  });

  it("includes the Cairo date and the speech style rules", () => {
    const out = buildCallInstructions(base);
    expect(out).toMatch(/Current date and time \(Cairo\): .+\./);
    expect(out).toContain("short plain sentences, one to three at a time, no markdown, lists, emojis, links or code.");
    expect(out).toContain("never pretend you did it");
    expect(out).toContain("if they switch language, switch with them");
  });
});

describe("chatMessageText", () => {
  it.each([
    [{ content: "  hello  " }, "hello"],
    [{ content: ["a", "b"] }, "a b"],
    [{ content: [{ text: "hi" }, { transcript: "there" }] }, "hi there"],
    [{ content: [{ text: "hi" }, "plain", { transcript: "yo" }] }, "hi plain yo"],
    [{ content: [{ other: 1 }] }, ""],
    [{ content: 42 }, ""],
    [{ content: null }, ""],
    [{}, ""],
    [{ content: [] }, ""],
    [{ content: ["  ", "x"] }, "x"],
  ])("extracts %j -> %j", (item, expected) => {
    expect(chatMessageText(item)).toBe(expected);
  });
});
