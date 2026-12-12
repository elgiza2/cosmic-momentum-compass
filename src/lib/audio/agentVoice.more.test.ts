// @vitest-environment node
import { describe, expect, it } from "vitest";
import { assignAgentVoices, prefersVoiceReply, resolveLanguage, resolveVoice, voicesForLanguage, type Voice } from "./agentVoice";

const voices: Voice[] = [
  { id: "v-en-1", name: "English One", language: "en" },
  { id: "v-en-2", name: "English Two", language: "en" },
  { id: "v-ar-1", name: "Arabic One", language: "ar" },
  { id: "v-fr-1", name: "French One", language: "fr" },
];

describe("resolveLanguage", () => {
  it.each([
    ["Auto", "ar", "ar"],
    ["", "ar", "ar"],
    ["English", "ar", "en"],
    ["العربية", "en", "ar"],
    ["Español", "en", "es"],
    ["Français", "en", "fr"],
    ["Deutsch", "en", "de"],
    ["ar", "en", "ar"],
    ["ar-EG", "en", "ar"],
    ["en_US", "ar", "en"],
    ["EN", "ar", "en"],
    ["fr-FR", "ar", "fr"],
    ["unknown-xy", "ar", "unknown"],
  ])("resolves (%s, %s) -> %s", (setting, user, expected) => {
    expect(resolveLanguage(setting, user)).toBe(expected);
  });

  it("falls back to en for an empty result", () => {
    expect(resolveLanguage("-", "en")).toBe("en");
  });
});

describe("assignAgentVoices", () => {
  it("assigns deterministically by agent id hash", () => {
    const once = assignAgentVoices(voices, ["bot-a", "bot-b"]);
    const twice = assignAgentVoices(voices, ["bot-a", "bot-b"]);
    expect(once).toEqual(twice);
    expect(Object.values(once)).toHaveLength(2);
  });

  it("assigns different voices to different agents when possible", () => {
    const assigned = assignAgentVoices(voices, ["bot-a", "bot-b", "bot-c", "bot-d"]);
    expect(new Set(Object.values(assigned)).size).toBe(4);
  });

  it("reuses voices when agents outnumber voices", () => {
    const assigned = assignAgentVoices(voices.slice(0, 2), ["a", "b", "c"]);
    expect(Object.keys(assigned)).toHaveLength(3);
  });

  it("keeps existing assignments and never reassigns them", () => {
    const assigned = assignAgentVoices(voices, ["bot-a", "bot-b"], { "bot-a": "v-fr-1" });
    expect(assigned["bot-a"]).toBe("v-fr-1");
    expect(assigned["bot-b"]).not.toBe("v-fr-1");
  });

  it("dedupes agent ids and sorts voices by id", () => {
    const assigned = assignAgentVoices(voices, ["bot-b", "bot-a", "bot-a"]);
    expect(Object.keys(assigned).sort()).toEqual(["bot-a", "bot-b"]);
  });

  it("returns existing assignments unchanged when there are no voices", () => {
    expect(assignAgentVoices([], ["bot-a"], { "bot-a": "v-x" })).toEqual({ "bot-a": "v-x" });
    expect(assignAgentVoices([], ["bot-a"])).toEqual({});
  });
});

describe("voicesForLanguage", () => {
  it("filters by resolved language", () => {
    expect(voicesForLanguage(voices, "en").map((v) => v.id)).toEqual(["v-en-1", "v-en-2"]);
    expect(voicesForLanguage(voices, "ar").map((v) => v.id)).toEqual(["v-ar-1"]);
    expect(voicesForLanguage(voices, "ar-EG").map((v) => v.id)).toEqual(["v-ar-1"]);
  });

  it("returns none for an unmatched language", () => {
    expect(voicesForLanguage(voices, "de")).toEqual([]);
  });
});

describe("resolveVoice", () => {
  const settings = { voice: "", language: "Auto", speed: 1 };
  it("picks a same-language voice", () => {
    const out = resolveVoice(voices, "bot-a", ["bot-a"], settings, "ar");
    expect(out.language).toBe("ar");
    expect(out.voiceId).toBe("v-ar-1");
  });

  it("never falls back to another language's voice (Phase 4)", () => {
    const out = resolveVoice(voices, "bot-a", ["bot-a"], settings, "de");
    expect(out.language).toBe("de");
    expect(out.voiceId).toBe("");
  });

  it("honours an explicitly stored voice", () => {
    const out = resolveVoice(voices, "bot-a", ["bot-a"], { ...settings, voice: "v-fr-1" }, "fr");
    expect(out.voiceId).toBe("v-fr-1");
  });

  it("ignores an explicit voice outside the language pool", () => {
    // The explicit voice is only searched inside the same-language pool, so
    // a French voice is not used when the user language is English.
    const out = resolveVoice(voices, "bot-a", ["bot-a"], { ...settings, voice: "v-fr-1", autoVoiceId: "v-en-2" }, "en");
    expect(out.voiceId).toBe("v-en-2");
  });

  it("honours the automatic voice id when no explicit voice is set", () => {
    const out = resolveVoice(voices, "bot-a", ["bot-a"], { ...settings, autoVoiceId: "v-en-2" }, "en");
    expect(out.voiceId).toBe("v-en-2");
  });

  it("returns an empty voice id when the catalogue is empty", () => {
    expect(resolveVoice([], "bot-a", ["bot-a"], settings, "en").voiceId).toBe("");
  });
});

describe("prefersVoiceReply", () => {
  it.each([
    ["recording", "hello", true],
    ["recording", "  ", false],
    ["recording", "", false],
    ["recording", "```code```", false],
    ["recording", "x".repeat(5001), false],
    ["recording", "x".repeat(5000), true],
    ["other", "hello", false],
    [undefined, "hello", false],
    ["", "hello", false],
  ])("prefersVoiceReply(%j, len=%s) -> %s", (origin, text, expected) => {
    expect(prefersVoiceReply(origin, text)).toBe(expected);
  });
});
