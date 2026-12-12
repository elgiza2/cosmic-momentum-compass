import { it, expect } from "vitest";
import { BOT_SHAPES, lookFor, normalizeBotShape } from "./botLooks";

it("offers only the original four bot shapes", () => {
  expect(BOT_SHAPES.map((shape) => shape.id)).toEqual(["cloud", "heart", "ghost", "bolt"]);
  const shapes = Array.from({ length: 40 }, (_, i) => lookFor({ id: `bot-${i}`, name: "Bot" }).shape);
  expect(shapes.every((shape) => ["cloud", "heart", "ghost", "bolt"].includes(shape))).toBe(true);
  expect(new Set(shapes).size).toBeGreaterThan(1);
});

it("maps removed shapes back onto the original four", () => {
  for (const kept of ["cloud", "heart", "ghost", "bolt"]) expect(normalizeBotShape(kept)).toBe(kept);
  // Rejected Dec 12 characters fall back to the round bot.
  for (const gone of ["cat", "robot", "sprite", "owl", "panda", "astro", "nova", "boba", "sprout", "ba-cat", "unknown-shape"]) {
    expect(normalizeBotShape(gone)).toBe("cloud");
  }
  expect(normalizeBotShape("heart2")).toBe("heart");
  expect(normalizeBotShape("moon")).toBe("ghost");
  expect(normalizeBotShape("diamond")).toBe("bolt");
});

it("keeps the primary bot a white round bot", () => {
  expect(lookFor({ name: "Ceyo", isDefault: true })).toEqual({ shape: "cloud", hex: "#ffffff" });
});
