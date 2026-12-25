/** Bot character looks: shape + solid colour, stored on this device per bot id. */
import type { AgentColor } from "@/lib/agentsky/client";

export type BotShape = { id: string; clip?: string; radius?: string; defaultHex: string; image?: string; /** Median body luminance of the image (measured Dec 23, 2026); anchors exact recoloring. */ lum?: number };

/** First four are the landing-page robots (owner order Dec 23, 2026:
 *  the old cloud/heart/ghost/bolt flat shapes were wrong — the landing
 *  crew takes their place: lavender, Ceyo red, aurora, Ceyo black). */
export const BOT_SHAPES: BotShape[] = [
  { id: "landing-lavender", defaultHex: "#ffffff" },
  { id: "landing-ceyo", defaultHex: "#ffffff", image: "/brand/ceyo-char-red.webp", lum: 0.116 },
  { id: "landing-aurora", defaultHex: "#ffffff" },
  { id: "landing-ceyo-black", defaultHex: "#ffffff", image: "/brand/ceyo-char.webp", lum: 0.057 },
  // Shodi HQ characters, alongside the original four (owner order Dec 17).
  { id: "shodi-shodi", defaultHex: "#ffffff", image: "/brand/characters/shodi-shodi.webp", lum: 0.699 },
  { id: "shodi-anchor", defaultHex: "#ffffff", image: "/brand/characters/shodi-anchor.webp", lum: 0.635 },
  { id: "shodi-challenger", defaultHex: "#ffffff", image: "/brand/characters/shodi-challenger.webp", lum: 0.574 },
  { id: "shodi-quietflame", defaultHex: "#ffffff", image: "/brand/characters/shodi-quietflame.webp", lum: 0.292 },
  { id: "shodi-stargazer", defaultHex: "#ffffff", image: "/brand/characters/shodi-stargazer.webp", lum: 0.513 },
  { id: "shodi-storyweaver", defaultHex: "#ffffff", image: "/brand/characters/shodi-storyweaver.webp", lum: 0.459 },
  { id: "shodi-sunbeam", defaultHex: "#ffffff", image: "/brand/characters/shodi-sunbeam.webp", lum: 0.702 },
  { id: "shodi-wanderer", defaultHex: "#ffffff", image: "/brand/characters/shodi-wanderer.webp", lum: 0.387 },
  { id: "shodi-wildcard", defaultHex: "#ffffff", image: "/brand/characters/shodi-wildcard.webp", lum: 0.479 },
];

/** Removed shapes (incl. the rejected Dec 12 characters) map onto the
 *  original four, so saved bots keep a stable look and never break. */
const LEGACY_SHAPES: Record<string, string> = {
  // Removed flat shapes (incl. cloud/heart/ghost/bolt, Dec 23) upgrade
  // onto the landing robots so saved bots keep a stable look.
  cloud: "landing-lavender", heart: "landing-ceyo", ghost: "landing-aurora", bolt: "landing-ceyo-black",
  circle: "landing-lavender", square: "landing-lavender", puff: "landing-lavender", drop: "landing-lavender", pill: "landing-lavender",
  pebble: "landing-lavender", blob: "landing-lavender", arch: "landing-lavender", hexagon: "landing-lavender", egg: "landing-lavender",
  leaf: "landing-lavender", ticket: "landing-lavender",
  heart2: "landing-ceyo", flower: "landing-ceyo",
  moon: "landing-aurora", shield: "landing-aurora",
  diamond: "landing-ceyo-black", triangle: "landing-ceyo-black", hex: "landing-ceyo-black", octagon: "landing-ceyo-black", cross: "landing-ceyo-black",
  cat: "landing-lavender", robot: "landing-lavender", sprite: "landing-lavender",
  owl: "landing-lavender", panda: "landing-lavender", astro: "landing-lavender",
  nova: "landing-lavender", boba: "landing-lavender", sprout: "landing-lavender",
};

export function normalizeBotShape(id: string): string {
  if (BOT_SHAPES.some((shape) => shape.id === id)) return id;
  return LEGACY_SHAPES[id] || "landing-lavender";
}

export const BOT_COLORS: { hex: string; agent: AgentColor }[] = [
  { hex: "#ffffff", agent: "mono" },
  { hex: "#ec4899", agent: "rose" },
  { hex: "#ff6a00", agent: "ember" },
  { hex: "#ffd60a", agent: "sun" },
  { hex: "#14c96b", agent: "mint" },
  { hex: "#151515", agent: "mono" },
];

const FALLBACK: Record<AgentColor, string> = {
  aurora: "#ec4899", ocean: "#ec4899", ember: "#ff6a00", mint: "#14c96b", sun: "#ffd60a", rose: "#ec4899", mono: "#ffffff",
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

/** Blue/purple bot colours are removed (owner rule: no blue in the app,
 *  pink #ec4899 is the Ceyo accent) — saved looks in those colours come
 *  back as Ceyo pink instead of the weird colour. */
/** Legacy palette hexes kept mapping to their original colour family
 *  (heart red was "ember" before the palette shrank to six). */
const LEGACY_HEX: Record<string, string> = { "#ff2d46": "#ff6a00" };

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
  // A look the user picked (signup slides / bot editor) wins even for the
  // primary bot; the landing Ceyo robot is only the untouched default.
  const stored = agent.look?.shape ? agent.look : agent.id ? readAll()[agent.id] : undefined;
  if (stored?.shape && typeof stored.shape === "string")
    return { shape: normalizeBotShape(stored.shape), hex: typeof stored.hex === "string" && HEX.test(stored.hex) ? normalizeBotHex(stored.hex) : FALLBACK[agent.color || "mono"] };
  if (agent.isDefault) return { shape: "landing-ceyo", hex: "#ffffff" };
  const seed = hash(agent.id || agent.name);
  // Distinct character + one of only six palette colours per bot.
  return { shape: BOT_SHAPES[seed % BOT_SHAPES.length].id, hex: BOT_COLORS[Math.floor(seed / BOT_SHAPES.length) % BOT_COLORS.length].hex };
}

export function shapeStyle(look: BotLook): Record<string, string> {
  const shape = BOT_SHAPES.find((s) => s.id === normalizeBotShape(look.shape)) || BOT_SHAPES[0];
  // Our bot's face is white half-moon eyes on the body; keep them visible on
  // dark fills (the default black bot) and dark on light fills (white bot).
  // Inline, so it wins over the agent-hub.css --ag-eye defaults.
  const rgb = rgbOf(look.hex);
  const luminance = rgb ? (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255 : 0;
  return { "--look-fill": look.hex, "--look-clip": shape.clip || "none", "--look-radius": shape.radius || "0", "--ag-eye": luminance > 0.72 ? "#151515" : "#ffffff" };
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
