/**
 * HMAC signing for the voice-turn endpoint, shared by the LiveKit worker
 * (signer) and the app server (verifier). Node-only (node:crypto) — never
 * imported by browser code.
 *
 * Key: CEYO_VOICE_TURN_SECRET when set on both sides, otherwise derived
 * from the existing LiveKit API secret (the worker host already has
 * LIVEKIT_API_SECRET; managed LiveKit agents receive it automatically), so
 * no new secret is required to go live. Derivation domain-separates the
 * signing key from the LiveKit credential itself.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const VOICE_TURN_TIMESTAMP_HEADER = "x-ceyo-timestamp";
export const VOICE_TURN_SIGNATURE_HEADER = "x-ceyo-signature";
/** Replay window for a signed turn request. */
export const VOICE_TURN_MAX_SKEW_MS = 5 * 60_000;

export function voiceTurnKey(secret: string): Buffer {
  return createHash("sha256").update(`ceyo-voice-turn-v1:${secret}`).digest();
}

/** The secret both sides sign with: explicit override, else LiveKit secret. */
export function voiceTurnSecret(env: NodeJS.ProcessEnv = process.env): string {
  return (env.CEYO_VOICE_TURN_SECRET || env.LIVEKIT_API_SECRET || "").trim();
}

export function signVoiceTurn(secret: string, body: string, timestampMs: number): string {
  return createHmac("sha256", voiceTurnKey(secret)).update(`${timestampMs}.${body}`).digest("hex");
}

export function voiceTurnHeaders(secret: string, body: string, nowMs = Date.now()): Record<string, string> {
  return {
    "Content-Type": "application/json",
    [VOICE_TURN_TIMESTAMP_HEADER]: String(nowMs),
    [VOICE_TURN_SIGNATURE_HEADER]: signVoiceTurn(secret, body, nowMs),
  };
}

/** Constant-time verification with a replay window. Any doubt → false. */
export function verifyVoiceTurn(
  secret: string,
  body: string,
  timestampHeader: string | null,
  signatureHeader: string | null,
  nowMs = Date.now(),
): boolean {
  if (!secret || !timestampHeader || !signatureHeader) return false;
  const ts = Number(timestampHeader);
  if (!Number.isFinite(ts) || Math.abs(nowMs - ts) > VOICE_TURN_MAX_SKEW_MS) return false;
  const expected = signVoiceTurn(secret, body, ts);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signatureHeader.trim().toLowerCase(), "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Deterministic UUID for idempotent voice-turn message rows. */
export function deterministicUuid(seed: string): string {
  const hex = createHash("sha256").update(seed).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${((parseInt(hex.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, "0")}${hex.slice(18, 20)}-${hex.slice(20, 32)}`;
}
