import { it, expect } from "vitest";
import { BOT_SHAPES, isCharacterShape, lookFor, normalizeBotShape } from "./botLooks";

it("offers only the round bot plus the three new characters", () => {
  expect(BOT_SHAPES.map((shape) => shape.id)).toEqual(["cloud", "owl", "panda", "astro"]);
  const shapes = Array.from({ length: 40 }, (_, i) => lookFor({ id: `bot-${i}`, name: "Bot" }).shape);
  expect(shapes.every((shape) => ["cloud", "owl", "panda", "astro"].includes(shape))).toBe(true);
  expect(new Set(shapes).size).toBeGreaterThan(1);
});

it("falls back to the round bot for every removed shape", () => {
  for (const old of ["cat", "robot", "sprite", "heart", "ghost", "bolt", "circle", "heart2", "moon", "diamond", "ba-cat", "ba-ghost", "unknown-shape"]) {
    expect(normalizeBotShape(old)).toBe("cloud");
  }
  for (const kept of ["cloud", "owl", "panda", "astro"]) expect(normalizeBotShape(kept)).toBe(kept);
});

it("marks only the three new bots as full characters", () => {
  expect(isCharacterShape("cloud")).toBe(false);
  expect(isCharacterShape("owl")).toBe(true);
  expect(isCharacterShape("panda")).toBe(true);
  expect(isCharacterShape("astro")).toBe(true);
});

it("keeps the primary bot a white round bot", () => {
  expect(lookFor({ name: "Ceyo", isDefault: true })).toEqual({ shape: "cloud", hex: "#ffffff" });
});
