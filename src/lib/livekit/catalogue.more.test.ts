// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildVoiceCatalogue, CURATED_VOICES, storedVoicesFromLooks } from "./catalogue";
import { LIVEKIT_DEFAULT_VOICE_ID } from "./session";

describe("CURATED_VOICES", () => {
  it("starts with the Arabic default voice (Maryam)", () => {
    expect(CURATED_VOICES[0].name).toBe("Maryam");
    expect(CURATED_VOICES[0].language).toBe("ar");
    expect(CURATED_VOICES.some((v) => v.id === LIVEKIT_DEFAULT_VOICE_ID)).toBe(true);
  });

  it("has unique ids and native entries per language", () => {
    const ids = CURATED_VOICES.map((v) => v.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const v of CURATED_VOICES) {
      // Cartesia UUIDs, except fa/sw Inworld sentinels (no native voice).
      expect(v.id).toMatch(/^(?:[0-9a-f-]{36}|inworld:(?:fa|sw))$/);
      expect(v.name.trim().length).toBeGreaterThan(0);
      expect(v.language).toMatch(/^[a-z]{2}(-[a-z]{2})?$/);
    }
  });

  it("names the known voices", () => {
    expect(CURATED_VOICES.map((v) => v.name)).toContain("Jacqueline");
    expect(CURATED_VOICES.map((v) => v.name)).toContain("Blake");
    expect(CURATED_VOICES.map((v) => v.name)).toContain("Warm narrator");
  });
});

describe("buildVoiceCatalogue", () => {
  it("returns the curated list when nothing is stored", () => {
    expect(buildVoiceCatalogue([])).toEqual(CURATED_VOICES);
  });

  it("appends stored voices after the curated ones", () => {
    const stored = [{ id: "11111111-1111-1111-1111-111111111111", name: "Mine", language: "ar" }];
    const out = buildVoiceCatalogue(stored);
    expect(out.slice(0, CURATED_VOICES.length)).toEqual(CURATED_VOICES);
    expect(out.at(-1)).toEqual(stored[0]);
  });

  it("dedupes stored ids that are already curated", () => {
    const out = buildVoiceCatalogue([{ id: LIVEKIT_DEFAULT_VOICE_ID, name: "Other name" }]);
    expect(out).toEqual(CURATED_VOICES);
  });

  it("dedupes repeated stored ids", () => {
    const id = "22222222-2222-2222-2222-222222222222";
    const out = buildVoiceCatalogue([{ id }, { id, name: "again" }]);
    expect(out.filter((v) => v.id === id)).toHaveLength(1);
  });

  it("skips empty ids and names unnamed voices by id prefix", () => {
    const out = buildVoiceCatalogue([{ id: "" }, { id: "33333333-3333-3333-3333-333333333333" }]);
    expect(out).toHaveLength(CURATED_VOICES.length + 1);
    expect(out.at(-1)).toEqual({ id: "33333333-3333-3333-3333-333333333333", name: "Voice 33333333", language: "en" });
  });

  it("defaults a stored voice language to en", () => {
    const out = buildVoiceCatalogue([{ id: "44444444-4444-4444-4444-444444444444", name: "V" }]);
    expect(out.at(-1)?.language).toBe("en");
  });
});

describe("storedVoicesFromLooks", () => {
  const uuid = "55555555-5555-5555-5555-555555555555";
  const uuid2 = "66666666-6666-6666-6666-666666666666";

  it.each([
    [[{ voiceSettings: { voice: uuid, language: "ar" } }], [{ id: uuid, language: "ar" }]],
    [[{ voiceSettings: { autoVoiceId: uuid } }], [{ id: uuid, language: undefined }]],
    [[{ voiceSettings: { voice: uuid, autoVoiceId: uuid2, language: "en" } }], [{ id: uuid, language: "en" }, { id: uuid2, language: "en" }]],
    [[{ voiceSettings: { voice: "Not set", autoVoiceId: uuid } }], [{ id: uuid, language: undefined }]],
    [[{ voiceSettings: { voice: "not-a-uuid" } }], []],
    [[{ voiceSettings: { language: "Auto", voice: uuid } }], [{ id: uuid, language: undefined }]],
    [[null, undefined, 42, "x", {}], []],
    [[{ voiceSettings: null }], []],
    [[{ voiceSettings: "nope" }], []],
    [[{ voiceSettings: { voice: uuid.toUpperCase() } }], [{ id: uuid.toUpperCase(), language: undefined }]],
  ])("extracts %j -> %j", (looks, expected) => {
    expect(storedVoicesFromLooks(looks as never)).toEqual(expected);
  });

  it("collects from several looks in order", () => {
    const out = storedVoicesFromLooks([
      { voiceSettings: { voice: uuid } },
      { voiceSettings: { voice: uuid2 } },
    ]);
    expect(out.map((v) => v.id)).toEqual([uuid, uuid2]);
  });
});
