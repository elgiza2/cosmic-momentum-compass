import { it, expect } from "vitest";
import { BOT_SHAPES, lookFor, normalizeBotShape } from "./botLooks";

it("only offers the four kept bot shapes", () => {
  expect(BOT_SHAPES.map((shape) => shape.id)).toEqual(["cloud", "heart", "ghost", "bolt"]);
  const shapes = Array.from({ length: 40 }, (_, i) => lookFor({ id: `bot-${i}`, name: "Bot" }).shape);
  expect(shapes.every((shape) => ["cloud", "heart", "ghost", "bolt"].includes(shape))).toBe(true);
  expect(new Set(shapes).size).toBeGreaterThan(1);
});

it("maps removed shapes deterministically onto the four kept shapes", () => {
  expect(normalizeBotShape("circle")).toBe("cloud");
  expect(normalizeBotShape("heart2")).toBe("heart");
  expect(normalizeBotShape("moon")).toBe("ghost");
  expect(normalizeBotShape("diamond")).toBe("bolt");
  expect(normalizeBotShape("unknown-shape")).toBe("cloud");
  for (const kept of ["cloud", "heart", "ghost", "bolt"]) expect(normalizeBotShape(kept)).toBe(kept);
});

it("keeps the primary bot a white cloud", () => {
  expect(lookFor({ name: "Ceyo", isDefault: true })).toEqual({ shape: "cloud", hex: "#ffffff" });
});

it("maps shapes saved during the reverted bot-avatars experiment back to kept shapes", () => {
  expect(normalizeBotShape("ba-ghost")).toBe("ghost");
  expect(normalizeBotShape("ba-cloud")).toBe("cloud");
  expect(normalizeBotShape("ba-cat")).toBe("cloud");
  expect(normalizeBotShape("ba-star")).toBe("cloud");
});
