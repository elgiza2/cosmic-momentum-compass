import { z } from "zod";

export const speechInput = z.object({
  text: z.string().trim().min(1).max(5000),
  // Cartesia voice UUID, or an Inworld sentinel ("inworld:fa" / "inworld:sw")
  // for languages with no native Cartesia voice.
  voiceId: z.string().regex(/^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|inworld:[a-z]{2})$/i),
  language: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/).default("en"),
});

/** Catalogue voice. `model` is set only for non-Cartesia entries (fa/sw). */
export type Voice = { id: string; name: string; language: string; model?: string };

export function speechText(text: string) {
  return text.replace(/```[\s\S]*?```/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\[\[speaker:[^\]]*\]\]/g, "").replace(/[#*_`>]/g, "").trim();
}
