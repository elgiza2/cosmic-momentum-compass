/** Bot character looks: shape + solid colour, stored on this device per bot id. */
import type { AgentColor } from "@/lib/agentsky/client";

export type BotShape = { id: string; clip?: string; radius?: string; character?: boolean; defaultHex: string };

/** Owner order 2026-12-12: keep only the round bot plus three premium
 *  plush mascots (Nova, Boba, Sprout) — v3; owl/panda/astro rejected. */
export const BOT_SHAPES: BotShape[] = [
  { id: "cloud", radius: "58% 52% 46% 54% / 60% 58% 44% 46%", defaultHex: "#ffffff" },
  { id: "nova", character: true, defaultHex: "#8a55ff" },
  { id: "boba", character: true, defaultHex: "#d99a55" },
  { id: "sprout", character: true, defaultHex: "#3ecf9b" },
];

/** Rejected v2 characters map to their closest v3 mascot. */
const LEGACY_CHARACTER: Record<string, string> = { owl: "sprout", panda: "boba", astro: "nova" };

export function isCharacterShape(id: string): boolean {
  return BOT_SHAPES.some((shape) => shape.id === id && shape.character);
}

/** Every removed/legacy shape (heart, ghost, bolt, ba-* experiment, …)
 *  falls back to the round bot, so existing saved bots never break. */
export function normalizeBotShape(id: string): string {
  if (BOT_SHAPES.some((shape) => shape.id === id)) return id;
  return LEGACY_CHARACTER[id] || "cloud";
}

export const BOT_COLORS: { hex: string; agent: AgentColor }[] = [
  { hex: "#ffffff", agent: "mono" },
  { hex: "#8f5e34", agent: "ember" },
  { hex: "#ff2d46", agent: "ember" },
  { hex: "#ff6a00", agent: "ember" },
  { hex: "#ff9f0a", agent: "sun" },
  { hex: "#14c96b", agent: "mint" },
  { hex: "#00b8a3", agent: "mint" },
  { hex: "#1484ff", agent: "ocean" },
  { hex: "#8a55ff", agent: "aurora" },
  { hex: "#ff2fa0", agent: "rose" },
  { hex: "#7a7a7a", agent: "mono" },
  { hex: "#ffd60a", agent: "sun" },
  { hex: "#5ac8fa", agent: "ocean" },
  { hex: "#30d158", agent: "mint" },
  { hex: "#bf5af2", agent: "aurora" },
  { hex: "#ff375f", agent: "rose" },
  { hex: "#a2845e", agent: "ember" },
];

const FALLBACK: Record<AgentColor, string> = {
  aurora: "#8a55ff", ocean: "#1484ff", ember: "#ff2d46", mint: "#14c96b", sun: "#ff9f0a", rose: "#ff2fa0", mono: "#7a7a7a",
};

export type BotLook = { shape: string; hex: string };
const KEY = "ceyo_bot_looks_v1";

function readAll(): Record<string, BotLook> {
  if (typeof window === "undefined") return {};
  try { return JSON.parse(window.localStorage.getItem(KEY) || "{}") || {}; } catch { return {}; }
}

export function setBotLook(id: string, look: BotLook) {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(KEY, JSON.stringify({ ...readAll(), [id]: look })); } catch { /* storage unavailable */ }
}

function hash(value: string) { let h = 0; for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) | 0; return Math.abs(h); }

export function lookFor(agent: { id?: string; name: string; color?: AgentColor; isDefault?: boolean }): BotLook {
  if (agent.isDefault) return { shape: "cloud", hex: "#ffffff" };
  const stored = agent.id ? readAll()[agent.id] : undefined;
  if (stored?.shape) return { ...stored, shape: normalizeBotShape(stored.shape) };
  const seed = hash(agent.id || agent.name);
  return { shape: BOT_SHAPES[seed % BOT_SHAPES.length].id, hex: FALLBACK[agent.color || "mono"] };
}

export function shapeStyle(look: BotLook): Record<string, string> {
  const shape = BOT_SHAPES.find((s) => s.id === normalizeBotShape(look.shape)) || BOT_SHAPES[0];
  return { "--look-fill": look.hex, "--look-clip": shape.clip || "none", "--look-radius": shape.radius || "0" };
}

export function agentColorFor(hex: string): AgentColor {
  return BOT_COLORS.find((c) => c.hex === hex)?.agent || "mono";
}
