/** Bot character looks: shape + solid colour, stored on this device per bot id. */
import type { AgentColor } from "@/lib/agentsky/client";

export type BotShape = { id: string; clip?: string; radius?: string; defaultHex: string; image?: string; /** Median body luminance of the image (measured Dec 23, 2026); anchors exact recoloring. */ lum?: number; /** Live layers from the owner-approved preview v22 (Dec 29, 2026): the bot's own body with its own original eyes as a separate layer, so the face can blink/react without any redrawn or composite eyes. eyeY = eye centre height for blink/expression transforms. */ live?: { body: string; eyes: string; eyeY: string } };

/** The nine owner-approved live bots (Dec 29, 2026, preview v22: «ممتاز
 *  ضيفهم ف التطبيق بقا بالشكل ده»). Aurora, Shodi and My friend/lavender
 *  were removed by the owner; Ceyo is the original red with white eyes.
 *  No other characters are offered. */
/** Public assets must honor the Vite base: production serves at "/", the
 *  separate trial repo is served under "/ceyo-home-trial/", where absolute
 *  "/brand/..." paths 404. Prefixing with BASE_URL keeps both correct. */
const ASSET_BASE = `${(import.meta.env.BASE_URL || "/").replace(/\/?$/, "/")}`;
const assetPath = (path: string) => `${ASSET_BASE}${path.replace(/^\//, "")}`;
const live = (slug: string, eyeY: string) => ({ body: assetPath(`/brand/characters/live/${slug}-body.webp`), eyes: assetPath(`/brand/characters/live/${slug}-eyes.webp`), eyeY });
export const BOT_SHAPES: BotShape[] = [
  { id: "landing-ceyo", defaultHex: "#ffffff", image: assetPath("/brand/ceyo-char-red.webp"), lum: 0.116, live: live("ceyo", "57.4%") },
  { id: "shodi-anchor", defaultHex: "#ffffff", image: assetPath("/brand/characters/shodi-anchor.webp"), lum: 0.635, live: live("anchor", "56.2%") },
  { id: "shodi-challenger", defaultHex: "#ffffff", image: assetPath("/brand/characters/shodi-challenger.webp"), lum: 0.574, live: live("challenger", "58.1%") },
  { id: "shodi-quietflame", defaultHex: "#ffffff", image: assetPath("/brand/characters/shodi-quietflame.webp"), lum: 0.292, live: live("quietflame", "64.6%") },
  { id: "shodi-stargazer", defaultHex: "#ffffff", image: assetPath("/brand/characters/shodi-stargazer.webp"), lum: 0.513, live: live("stargazer", "50.2%") },
  { id: "shodi-storyweaver", defaultHex: "#ffffff", image: assetPath("/brand/characters/shodi-storyweaver.webp"), lum: 0.459, live: live("storyweaver", "44.7%") },
  { id: "shodi-sunbeam", defaultHex: "#ffffff", image: assetPath("/brand/characters/shodi-sunbeam.webp"), lum: 0.702, live: live("sunbeam", "50.2%") },
  { id: "shodi-wanderer", defaultHex: "#ffffff", image: assetPath("/brand/characters/shodi-wanderer.webp"), lum: 0.387, live: live("wanderer", "34.7%") },
  { id: "shodi-wildcard", defaultHex: "#ffffff", image: assetPath("/brand/characters/shodi-wildcard.webp"), lum: 0.479, live: live("wildcard", "51.3%") },
];

/** Removed shapes map onto the approved nine, so saved bots keep a stable
 *  look and never break: black Ceyo becomes the original red Ceyo,
 *  Aurora/lavender/Shodi (removed Dec 29, 2026) land on the nearest
 *  approved character. */
const LEGACY_SHAPES: Record<string, string> = {
  "landing-ceyo-black": "landing-ceyo",
  "landing-aurora": "shodi-stargazer",
  "landing-lavender": "shodi-sunbeam",
  "shodi-shodi": "shodi-anchor",
  cloud: "shodi-sunbeam", heart: "landing-ceyo", ghost: "shodi-stargazer", bolt: "landing-ceyo",
  circle: "shodi-sunbeam", square: "shodi-sunbeam", puff: "shodi-sunbeam", drop: "shodi-sunbeam", pill: "shodi-sunbeam",
  pebble: "shodi-sunbeam", blob: "shodi-sunbeam", arch: "shodi-sunbeam", hexagon: "shodi-sunbeam", egg: "shodi-sunbeam",
  leaf: "shodi-sunbeam", ticket: "shodi-sunbeam",
  heart2: "landing-ceyo", flower: "landing-ceyo",
  moon: "shodi-stargazer", shield: "shodi-stargazer",
  diamond: "landing-ceyo", triangle: "landing-ceyo", hex: "landing-ceyo", octagon: "landing-ceyo", cross: "landing-ceyo",
  cat: "shodi-sunbeam", robot: "shodi-sunbeam", sprite: "shodi-sunbeam",
  owl: "shodi-sunbeam", panda: "shodi-sunbeam", astro: "shodi-sunbeam",
  nova: "shodi-sunbeam", boba: "shodi-sunbeam", sprout: "shodi-sunbeam",
};

export function normalizeBotShape(id: string): string {
  if (BOT_SHAPES.some((shape) => shape.id === id)) return id;
  return LEGACY_SHAPES[id] || "shodi-sunbeam";
}

export function shapeLive(id: string): BotShape["live"] {
  return BOT_SHAPES.find((s) => s.id === normalizeBotShape(id))?.live;
}

// Exactly twelve clean colours (owner order 29 Dec 2026; corrected same
// day «الالوان غلط ف البوتات»: the first palette had near-duplicate pinks/
// ambers and no blue at all, while the bots themselves are red, teal, blue,
// sky, orange, gold, purple, magenta and grey). White = the character's
// own original colours, which is the default for every bot.
export const BOT_COLORS: { hex: string; agent: AgentColor }[] = [
  { hex: "#ffffff", agent: "mono" },
  { hex: "#151515", agent: "mono" },
  { hex: "#8a8a8a", agent: "mono" },
  { hex: "#ff3b1f", agent: "ember" },
  { hex: "#ff7a00", agent: "ember" },
  { hex: "#ffc400", agent: "sun" },
  { hex: "#22c55e", agent: "mint" },
  { hex: "#00b8a9", agent: "mint" },
  { hex: "#00a8e8", agent: "ocean" },
  { hex: "#2f5bff", agent: "ocean" },
  { hex: "#8b5cf6", agent: "aurora" },
  { hex: "#ec2ea6", agent: "rose" },
];

const FALLBACK: Record<AgentColor, string> = {
  aurora: "#ffffff", ocean: "#ffffff", ember: "#ffffff", mint: "#ffffff", sun: "#ffffff", rose: "#ffffff", mono: "#ffffff",
};

export type BotLook = { shape: string; hex: string };
const KEY = "ceyo_bot_looks_v1";

let readAllCache: { raw: string; value: Record<string, BotLook> } | null = null;
function readAll(): Record<string, BotLook> {
  if (typeof window === "undefined") return {};
  try {
    // Every avatar mount called this; parsing the same JSON dozens of
    // times per list render was pure main-thread waste.
    const raw = window.localStorage.getItem(KEY) || "{}";
    if (readAllCache?.raw === raw) return readAllCache.value;
    const v: unknown = JSON.parse(raw);
    const value = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, BotLook>) : {};
    readAllCache = { raw, value };
    return value;
  } catch { return {}; }
}
const HEX = /^#[0-9a-f]{6}$/i;

export function setBotLook(id: string, look: BotLook) {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(KEY, JSON.stringify({ ...readAll(), [id]: look })); window.dispatchEvent(new Event("ceyo-bot-look")); } catch { /* storage unavailable */ }
}

/** Saved hexes from older palettes normalize to the nearest of the
 *  twelve clean colours, so a chosen colour family never jumps. */
const LEGACY_HEX: Record<string, string> = {};

export function normalizeBotHex(hex: string): string {
  const wanted = hex.trim().toLowerCase();
  if (LEGACY_HEX[wanted]) return LEGACY_HEX[wanted];
  if (BOT_COLORS.some((c) => c.hex === wanted)) return wanted;
  const n = parseInt(wanted.slice(1), 16);
  const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  let best = BOT_COLORS[0].hex, bestD = Infinity;
  for (const c of BOT_COLORS) { const m = parseInt(c.hex.slice(1), 16); const d = (r-(m>>16))**2 + (g-((m>>8)&255))**2 + (b-(m&255))**2; if (d < bestD) { bestD = d; best = c.hex; } }
  return best;
}

function hash(value: string) { let h = 0; for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) | 0; return Math.abs(h); }

export function lookFor(agent: { id?: string; name: string; color?: AgentColor; isDefault?: boolean; look?: Partial<BotLook> | null }): BotLook {
  if (agent.isDefault) return { shape: "landing-ceyo", hex: "#ffffff" };
  const stored = agent.look?.shape ? agent.look : agent.id ? readAll()[agent.id] : undefined;
  if (stored?.shape && typeof stored.shape === "string")
    return { shape: normalizeBotShape(stored.shape), hex: typeof stored.hex === "string" && HEX.test(stored.hex) ? normalizeBotHex(stored.hex) : FALLBACK[agent.color || "mono"] };
  const seed = hash(agent.id || agent.name);
  // Distinct character in its OWN original colours (#ffffff = no tint).
  // A palette colour is applied only when the user picks one explicitly;
  // randomly tinting every bot made their colours wrong (owner, Dec 29).
  return { shape: BOT_SHAPES[seed % BOT_SHAPES.length].id, hex: "#ffffff" };
}

export function shapeStyle(look: BotLook): Record<string, string> {
  const shape = BOT_SHAPES.find((s) => s.id === normalizeBotShape(look.shape)) || BOT_SHAPES[0];
  return { "--look-fill": look.hex, "--look-clip": shape.clip || "none", "--look-radius": shape.radius || "0" };
}

export function agentColorFor(hex: string): AgentColor {
  const wanted = (hex || "").trim().toLowerCase();
  if (!HEX.test(wanted)) return "mono";
  // Saved/legacy hexes (e.g. heart red #ff2d46) map to the nearest palette
  // colour instead of dropping to mono; exact palette hexes match as-is.
  return BOT_COLORS.find((c) => c.hex === normalizeBotHex(wanted))?.agent || "mono";
}

export function shapeImage(id: string): string | undefined {
  return BOT_SHAPES.find((s) => s.id === normalizeBotShape(id))?.image;
}

/** Colour picker tinting (owner report Dec 23, 2026: «الوان البوتات مش
 *  بتتغير» — the landing robots ignored the chosen colour entirely).
 *  White is the character's own colours; every other palette colour
 *  recolors the robot: drawn SVG robots get gradient shades of the hex,
 *  image robots get a colorize filter (works even on the black robot,
 *  where a plain hue-rotate does nothing). */
function rgbOf(hex: string): [number, number, number] | null {
  const wanted = (hex || "").trim().toLowerCase();
  if (!HEX.test(wanted)) return null;
  const n = parseInt(wanted.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

function mixHex(hex: string, target: [number, number, number], amount: number): string {
  const rgb = rgbOf(hex) || [255, 255, 255];
  const mixed = rgb.map((v, i) => Math.round(v + (target[i] - v) * amount));
  return `#${mixed.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

export type BotTintShades = { light: string; soft: string; base: string; dark: string; deep: string };

export function tintShades(hex: string): BotTintShades | null {
  const wanted = (hex || "").trim().toLowerCase();
  if (!rgbOf(wanted) || wanted === "#ffffff") return null;
  return {
    light: mixHex(wanted, [255, 255, 255], 0.78),
    soft: mixHex(wanted, [255, 255, 255], 0.42),
    base: wanted,
    dark: mixHex(wanted, [0, 0, 0], 0.28),
    deep: mixHex(wanted, [0, 0, 0], 0.52),
  };
}

/** Exact recolor table for image robots (owner Dec 23, 2026: «الالوان مش
 *  بتتغير صح»). The old sepia colorize filter left the dark bodies muddy
 *  near-black whatever colour was picked. This maps pixel luminance to a
 *  shade ramp of the chosen colour, anchored at the character's measured
 *  median body luminance: body pixels land exactly on the chosen hex,
 *  shadows/highlights keep their shading, white eyes stay white.
 *  Returns feComponentTransfer tableValues per channel, or null for white
 *  (the character's own colours). */
export function botTintTable(hex: string, anchor = 0.12): { r: string; g: string; b: string } | null {
  const wanted = (hex || "").trim().toLowerCase();
  const base = rgbOf(wanted);
  if (!base || wanted === "#ffffff") return null;
  const a = Math.min(0.85, Math.max(0.03, anchor));
  const shade = (target: [number, number, number], amount: number): [number, number, number] =>
    base.map((v, i) => Math.round(v + (target[i] - v) * amount)) as [number, number, number];
  const points: [number, [number, number, number]][] = [
    [0, shade([0, 0, 0], 0.55)],
    [a * 0.45, shade([0, 0, 0], 0.28)],
    [a, base],
    [a + (1 - a) * 0.3, shade([255, 255, 255], 0.42)],
    [a + (1 - a) * 0.65, shade([255, 255, 255], 0.78)],
    [0.97, shade([255, 255, 255], 0.92)],
    [1, [255, 255, 255]],
  ];
  const at = (lum: number): [number, number, number] => {
    for (let i = 1; i < points.length; i++) {
      const [x1, c1] = points[i]; const [x0, c0] = points[i - 1];
      if (lum <= x1) { const t = x1 === x0 ? 0 : (lum - x0) / (x1 - x0); return c0.map((v, j) => v + (c1[j] - v) * t) as [number, number, number]; }
    }
    return points[points.length - 1][1];
  };
  const steps = 32; const cols: string[][] = [[], [], []];
  for (let i = 0; i <= steps; i++) at(i / steps).forEach((v, j) => cols[j].push((v / 255).toFixed(4)));
  return { r: cols[0].join(" "), g: cols[1].join(" "), b: cols[2].join(" ") };
}

export function shapeLuminance(id: string): number {
  return BOT_SHAPES.find((s) => s.id === normalizeBotShape(id))?.lum ?? 0.12;
}
