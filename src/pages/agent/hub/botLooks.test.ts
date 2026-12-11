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

import { BOT_AVATAR_TYPES, botAvatarTypeOf } from "./botLooks";
import { furStateFor, seedFor } from "./FurBotAvatar";

it("offers the 18 bot-avatars shapes alongside, stored as ba-<type>", () => {
  expect(BOT_AVATAR_TYPES).toHaveLength(18);
  for (const t of BOT_AVATAR_TYPES) {
    expect(normalizeBotShape(`ba-${t}`)).toBe(`ba-${t}`);
    expect(botAvatarTypeOf(`ba-${t}`)).toBe(t);
  }
  expect(botAvatarTypeOf("ba-nope")).toBeNull();
  expect(normalizeBotShape("ba-nope")).toBe("cloud");
  expect(botAvatarTypeOf("cloud")).toBeNull();
});

it("maps orb states to fur states and seeds deterministically", () => {
  expect(furStateFor("thinking")).toBe("working");
  expect(furStateFor("tool")).toBe("working");
  expect(furStateFor("sleeping")).toBe("sleeping");
  expect(furStateFor("idle")).toBe("default");
  expect(seedFor("bot-1")).toBe(seedFor("bot-1"));
  expect(seedFor("bot-1")).not.toBe(seedFor("bot-2"));
});
