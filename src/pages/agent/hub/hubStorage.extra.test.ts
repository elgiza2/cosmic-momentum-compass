import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_VOICE,
  EMPTY_HUB_LOCAL,
  colorForGroup,
  itemKey,
  loadHubLocal,
  makeGroup,
  saveHubLocal,
  voiceFor,
  type HubLocalState,
} from "./hubStorage";

describe("hubStorage — load/save edge cases", () => {
  beforeEach(() => localStorage.clear());

  it("returns the empty state when nothing is stored", () => {
    expect(loadHubLocal("u1")).toEqual(EMPTY_HUB_LOCAL);
  });

  it("returns the empty state for malformed JSON", () => {
    localStorage.setItem("megsy_agent_hub_v2:u1", "{not json");
    expect(loadHubLocal("u1")).toEqual(EMPTY_HUB_LOCAL);
  });

  it("round-trips a full state", () => {
    const state: HubLocalState = {
      groups: [{ id: "g1", name: "Team", coordinatorId: "b1", memberIds: ["b1", "b2"], category: "Work", createdAt: "2026-01-01" }],
      categories: { g1: "Work" },
      hidden: ["b9"],
      voices: { b1: { voice: "Nova", speed: 1.2, language: "en" } },
      pinned: ["b1"],
      unread: ["b2"],
      seen: { b1: "s1" },
    };
    saveHubLocal("u1", state);
    expect(loadHubLocal("u1")).toEqual(state);
  });

  it("scopes storage per user", () => {
    saveHubLocal("u1", { ...EMPTY_HUB_LOCAL, pinned: ["a"] });
    saveHubLocal("u2", { ...EMPTY_HUB_LOCAL, pinned: ["b"] });
    expect(loadHubLocal("u1").pinned).toEqual(["a"]);
    expect(loadHubLocal("u2").pinned).toEqual(["b"]);
  });

  it("uses the device key for an empty user id", () => {
    saveHubLocal("", { ...EMPTY_HUB_LOCAL, pinned: ["d"] });
    expect(localStorage.getItem("megsy_agent_hub_v2:device")).toContain("d");
  });

  it("drops invalid groups and keeps valid ones", () => {
    localStorage.setItem("megsy_agent_hub_v2:u1", JSON.stringify({
      groups: [
        { id: "g1", name: "Ok", coordinatorId: "b1", memberIds: ["b1", "b2"], category: "x", createdAt: "" },
        { id: "g2", name: "No members" },
        { id: "g3", name: "Bad member", coordinatorId: "b1", memberIds: ["b1", 42] },
        null,
      ],
      hidden: ["a", 1, null, "b"],
      pinned: "not-an-array",
      categories: [1, 2],
      voices: "nope",
      unread: ["u"],
      seen: null,
    }));
    const loaded = loadHubLocal("u1");
    expect(loaded.groups).toHaveLength(1);
    expect(loaded.groups[0].id).toBe("g1");
    expect(loaded.hidden).toEqual(["a", "b"]);
    expect(loaded.pinned).toEqual([]);
    // Arrays pass the typeof-object check, so a non-object categories value is kept as-is.
    expect(loaded.categories).toEqual([1, 2]);
    expect(loaded.voices).toEqual({});
    expect(loaded.unread).toEqual(["u"]);
    expect(loaded.seen).toEqual({});
  });

  it("survives a throwing localStorage on save", () => {
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
    try {
      expect(() => saveHubLocal("u1", EMPTY_HUB_LOCAL)).not.toThrow();
    } finally { spy.mockRestore(); }
  });
});

describe("makeGroup validation", () => {
  const base = { name: "  Traders  ", coordinatorId: "b1", memberIds: ["b1", "b2", "b2"] };

  it("trims the name, dedupes members and defaults the category", () => {
    const g = makeGroup(base);
    expect(g.name).toBe("Traders");
    expect(g.memberIds).toEqual(["b1", "b2"]);
    expect(g.category).toBe("Unassigned");
    expect(g.id).toMatch(/^group-/);
    expect(g.createdAt).toBeTruthy();
  });

  it("keeps a provided id, category and createdAt", () => {
    const g = makeGroup({ ...base, id: "group-x", category: "  Work ", createdAt: "2026-01-01T00:00:00Z" });
    expect(g.id).toBe("group-x");
    expect(g.category).toBe("Work");
    expect(g.createdAt).toBe("2026-01-01T00:00:00Z");
  });

  it.each([
    ["a", "between 2 and 60"],
    ["x".repeat(61), "between 2 and 60"],
    ["  ", "between 2 and 60"],
  ])("rejects a bad name %s", (name, msg) => {
    expect(() => makeGroup({ ...base, name })).toThrow(msg);
  });

  it("rejects a missing coordinator", () => {
    expect(() => makeGroup({ ...base, coordinatorId: "" })).toThrow("needs a coordinator");
  });

  it.each([
    [["b1"], "at least two bots"],
    [[], "at least two bots"],
    [["b1", "b2", "b3", "b4", "b5", "b6", "b7", "b8", "b9"], "up to eight bots"],
  ])("rejects member counts %s", (memberIds, msg) => {
    expect(() => makeGroup({ ...base, memberIds })).toThrow(msg);
  });

  it("drops falsy member ids before counting", () => {
    expect(() => makeGroup({ ...base, memberIds: ["b1", "", "b2"] })).not.toThrow();
  });
});

describe("hubStorage small helpers", () => {
  it.each([
    ["bot", "b1", "bot:b1"],
    ["group", "g1", "group:g1"],
  ])("itemKey(%s, %s) is %s", (kind, id, expected) => {
    expect(itemKey(kind as "bot" | "group", id)).toBe(expected);
  });

  it("voiceFor returns defaults when nothing is stored", () => {
    expect(voiceFor(EMPTY_HUB_LOCAL, "b1")).toEqual(DEFAULT_VOICE);
    expect(DEFAULT_VOICE).toEqual({ voice: "Not set", speed: 1, language: "Auto" });
  });

  it("voiceFor merges stored settings over defaults", () => {
    const local: HubLocalState = { ...EMPTY_HUB_LOCAL, voices: { b1: { voice: "Nova", speed: 1.5, language: "ar" } } };
    expect(voiceFor(local, "b1")).toEqual({ voice: "Nova", speed: 1.5, language: "ar" });
  });

  it("colorForGroup takes the first member color and falls back to aurora", () => {
    expect(colorForGroup(["mint", "rose"])).toBe("mint");
    expect(colorForGroup([])).toBe("aurora");
  });
});
