/**
 * Voice catalogue without a Cartesia account.
 *
 * LiveKit Inference TTS accepts a stored Cartesia voice id directly
 * (`cartesia/sonic-3.6:{voice_id}`), but there is no Inference endpoint that
 * lists voices — so the catalogue is:
 *  1. curated NATIVE voices for every product language (ids verified against
 *     Cartesia's public voice library, cartesia.ai/voices/library, on
 *     2026-12-12; each entry is a native speaker of its language), and
 *  2. every voice id already stored in the caller's own bots' `voiceSettings`.
 *
 * (2) is load-bearing: `ensureVoiceAssignments` drops a stored voice that is not
 * in the catalogue and reassigns a new one. Including stored ids guarantees no
 * bot ever changes voice because of this migration.
 *
 * fa/sw have no native Cartesia voice (sonic-3.6 does not speak them), so
 * they are Inworld tts-2 entries (Tier-2 cross-lingual per Inworld docs)
 * with a sentinel id and an explicit model — honest cross-lingual speech in
 * the right language, never another language's native voice.
 */
import type { Voice } from "@/lib/audio/voiceSchema";
import { LIVEKIT_DEFAULT_VOICE_ID, LIVEKIT_TTS_FALLBACK_MODEL, LIVEKIT_TTS_MODEL } from "./session";

export type StoredBotVoice = { id: string; name?: string; language?: string };

/**
 * Native voices per product language. First entry per language is the
 * default for that language (Arabic: Maryam). All ids are Cartesia library
 * voice ids verified 2026-12-12, except fa/sw (Inworld, no native id).
 */
export const NATIVE_VOICES: Voice[] = [
  // Arabic (Modern Standard; Maryam is the default)
  { id: "9825cf5f-6aff-412a-80c5-bc58a8d55bc4", name: "Maryam", language: "ar" },
  { id: "002622d8-19d0-4567-a16a-f99c7397c062", name: "Huda", language: "ar" },
  { id: "fc923f89-1de5-4ddf-b93c-6da2ba63428a", name: "Nour", language: "ar" },
  { id: "9cbad5f7-fbf6-4416-a22f-1ecc75ad40a2", name: "Youssef", language: "ar" },
  { id: "e3087ad8-7018-4154-9a87-11577f916cd4", name: "Omar", language: "ar" },
  // English (natural conversational; the long-standing default first)
  { id: LIVEKIT_DEFAULT_VOICE_ID, name: "Ceyo default", language: "en" },
  { id: "9626c31c-bec5-4cca-baa8-f8ba9e84c8bc", name: "Jacqueline", language: "en" },
  { id: "a167e0f3-df7e-4d52-a9c3-f949145efdab", name: "Blake", language: "en" },
  { id: "6f84f4b8-58a2-430c-8c79-688dad597532", name: "Warm narrator", language: "en" },
  // French
  { id: "92579402-6868-412e-b845-3efed0be7a9e", name: "Jade", language: "fr" },
  { id: "7c58f4a4-a72c-42fa-a503-41b9408820f3", name: "Inès", language: "fr" },
  // German
  { id: "9b4d08b6-0494-4301-ab92-9150f4ee2718", name: "Marlene", language: "de" },
  // Spanish
  { id: "de38f545-c574-44e8-9b54-a7d6fec1c6b1", name: "Marta", language: "es" },
  { id: "bef2ba57-5c10-433b-b215-3bef35110a81", name: "Camila", language: "es" },
  // Portuguese
  { id: "8d826d43-20ad-4c56-8d37-1048eccca1bf", name: "Larissa", language: "pt" },
  { id: "c9611be8-aae9-4a93-bb1c-98dd6b7d52a4", name: "Isabella", language: "pt" },
  // Italian
  { id: "d718e944-b313-4998-b011-d1cc078d4ef3", name: "Liv", language: "it" },
  { id: "90c7d657-9599-4cd0-9ed2-2568359e4d1a", name: "Sofia", language: "it" },
  // Dutch
  { id: "96355f3d-0179-4c9a-a8d8-11ef0779a9b8", name: "Noa", language: "nl" },
  { id: "225ba8cf-9fc2-4371-a78c-fe38ba38898a", name: "Anneliese", language: "nl" },
  // Polish
  { id: "d358377a-cd1d-45c5-abd0-701314e36cbe", name: "Marcin", language: "pl" },
  { id: "43e52207-96fc-4e01-aaf8-cae317e43fdb", name: "Kacper", language: "pl" },
  // Turkish
  { id: "fa7bfcdc-603c-4bf1-a600-a371400d2f8c", name: "Leyla", language: "tr" },
  { id: "8036098f-cff4-401e-bfba-f0a6a6e5e49b", name: "Elif", language: "tr" },
  // Russian
  { id: "064b17af-d36b-4bfb-b003-be07dba1b649", name: "Tatiana", language: "ru" },
  { id: "25b7aaa6-1670-42dc-b791-419322400803", name: "Daria", language: "ru" },
  // Ukrainian
  { id: "7246935f-0668-4490-a403-309608178d8d", name: "Yaryna", language: "uk" },
  // Hindi
  { id: "47f3bbb1-e98f-4e0c-92c5-5f0325e1e206", name: "Neha", language: "hi" },
  { id: "72656902-fb4b-4c31-af52-c3b68e2cae26", name: "Esha", language: "hi" },
  // Bengali
  { id: "59ba7dee-8f9a-432f-a6c0-ffb33666b654", name: "Pooja", language: "bn" },
  { id: "9c35520a-73f9-4c9e-b6c6-69027a3819bd", name: "Poulomi", language: "bn" },
  // Indonesian
  { id: "9076f14a-5602-48a7-bfd1-67ef9b40dd6d", name: "Safira", language: "id" },
  { id: "f3b7c445-d015-40f7-a665-9595e0bc0c90", name: "Intan", language: "id" },
  // Malay
  { id: "3a48017e-ad4d-42d0-b369-0905f73739a2", name: "Balqis", language: "ms" },
  { id: "2c6adcf6-1ff1-42c6-8162-26861f65853a", name: "Farhan", language: "ms" },
  // Vietnamese
  { id: "66dd66aa-0d97-4bc0-be78-e0560923ceef", name: "Hoa", language: "vi" },
  { id: "097283b8-f785-42e2-bbf0-83738e0be65a", name: "Ngoc", language: "vi" },
  // Thai
  { id: "4ff0f045-c140-4aa3-9210-529083f86fca", name: "Supannee", language: "th" },
  // Japanese
  { id: "579dc63a-1c19-4512-866a-1295dff18f0f", name: "Sakura", language: "ja" },
  { id: "63d6f469-8c2c-489d-b53f-d36f0bbdcd4b", name: "Ayako", language: "ja" },
  // Korean
  { id: "ce9ca2b6-2bed-4452-99bb-052e1ec0b534", name: "Seoyun", language: "ko" },
  { id: "1a602be4-3b57-4bef-a270-dfa5efed0541", name: "Yeji", language: "ko" },
  // Chinese (Mandarin) and Taiwanese Mandarin
  { id: "7e2a44d1-76b8-42b8-9507-fedfe3a803c8", name: "Jian", language: "zh" },
  { id: "453c418c-125e-4e5a-b048-03fec55d0963", name: "Feng", language: "zh-tw" },
  // Urdu
  { id: "862e933f-b21c-457b-8df8-8e35c6923ef8", name: "Nida", language: "ur" },
  { id: "01fc5e31-71e9-40dc-a220-06dbd4b4ed7e", name: "Zara", language: "ur" },
  // Swedish
  { id: "8c889eba-5b31-4179-8fb2-37bbee22db64", name: "Nils", language: "sv" },
  { id: "3528e5c3-02d3-4a43-ac10-e1b3f1f6277d", name: "Arvid", language: "sv" },
  // Persian / Swahili: no native Cartesia voice exists and sonic-3.6 cannot
  // speak them. Inworld tts-2 cross-lingual (Tier 2), sentinel id + model.
  { id: "inworld:fa", name: "Persian (Inworld)", language: "fa", model: LIVEKIT_TTS_FALLBACK_MODEL },
  { id: "inworld:sw", name: "Swahili (Inworld)", language: "sw", model: LIVEKIT_TTS_FALLBACK_MODEL },
];

/** Back-compat name: the curated catalogue is now the native catalogue. */
export const CURATED_VOICES: Voice[] = NATIVE_VOICES;

const baseLanguage = (language: string) => (language || "").toLowerCase().split(/[-_]/)[0];

/** Native voices for a language (exact locale first, then base language). */
export function nativeVoicesForLanguage(language: string): Voice[] {
  const wanted = (language || "").toLowerCase();
  const exact = NATIVE_VOICES.filter((v) => v.language === wanted);
  if (exact.length) return exact;
  return NATIVE_VOICES.filter((v) => baseLanguage(v.language) === baseLanguage(wanted));
}

/** The default native voice for a language, or null when none is catalogued. */
export function defaultNativeVoice(language: string): Voice | null {
  return nativeVoicesForLanguage(language)[0] ?? null;
}

/** Catalogue entry for a voice id, if it is a known native voice. */
export function nativeVoiceById(voiceId: string): Voice | null {
  return NATIVE_VOICES.find((v) => v.id === voiceId) ?? null;
}

/**
 * Resolve the TTS model + voice for a call server-side: an explicitly stored
 * voice is honoured only when it belongs to the call language (or is a
 * stored custom voice whose settings language matches); otherwise the
 * language's native default speaks. A language never falls back to another
 * language's voice.
 */
export function resolveCallVoice(input: {
  language: string;
  storedVoiceId?: string;
  storedLanguage?: string;
}): { voiceId: string; ttsModel: string; language: string } {
  const language = baseLanguage(input.language) || "en";
  const stored = (input.storedVoiceId || "").trim();
  if (stored) {
    const known = nativeVoiceById(stored);
    if (known && baseLanguage(known.language) === language) {
      return { voiceId: known.id, ttsModel: known.model || LIVEKIT_TTS_MODEL, language };
    }
    // Custom/stored voice: honour it only when the bot's own voice language
    // matches the call language (the owner picked it for that language).
    if (!known && baseLanguage(input.storedLanguage || "") === language && /^[0-9a-f-]{36}$/i.test(stored)) {
      return { voiceId: stored, ttsModel: LIVEKIT_TTS_MODEL, language };
    }
  }
  const native = defaultNativeVoice(language) || defaultNativeVoice("en")!;
  return { voiceId: native.id, ttsModel: native.model || LIVEKIT_TTS_MODEL, language };
}

/** Merge native voices with the caller's stored bot voices; native first, deduped by id. */
export function buildVoiceCatalogue(stored: StoredBotVoice[]): Voice[] {
  const seen = new Set<string>();
  const out: Voice[] = [];
  const push = (v: Voice) => {
    if (!v.id || seen.has(v.id)) return;
    seen.add(v.id);
    out.push(v);
  };
  for (const v of NATIVE_VOICES) push(v);
  for (const s of stored) {
    push({
      id: s.id,
      name: s.name || `Voice ${s.id.slice(0, 8)}`,
      language: s.language || "en",
    });
  }
  return out;
}

/** Pull stored voice ids out of bot `look` rows (owner-scoped query happens at the call site). */
export function storedVoicesFromLooks(looks: unknown[]): StoredBotVoice[] {
  const out: StoredBotVoice[] = [];
  for (const look of looks) {
    if (!look || typeof look !== "object") continue;
    const settings = (look as { voiceSettings?: unknown }).voiceSettings;
    if (!settings || typeof settings !== "object") continue;
    const s = settings as { voice?: unknown; autoVoiceId?: unknown; language?: unknown };
    const language = typeof s.language === "string" && s.language !== "Auto" ? s.language : undefined;
    // Stored ids are Cartesia UUIDs; "Not set" means unconfigured and must never enter the catalogue.
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    for (const id of [s.voice, s.autoVoiceId]) {
      if (typeof id === "string" && uuid.test(id)) out.push({ id, language });
    }
  }
  return out;
}
