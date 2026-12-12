import { describe, expect, it, beforeEach } from "vitest";
import { isMultiline, isNearBottom, loadDraft, loadScroll, saveDraft, saveScroll, shouldSendOnEnter } from "./chatComfort";

describe("chat comfort", () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

  it("keeps a draft per chat and clears it when empty", () => {
    saveDraft("bot:1", "مسودة");
    saveDraft("bot:2", "other");
    expect(loadDraft("bot:1")).toBe("مسودة");
    expect(loadDraft("bot:2")).toBe("other");
    saveDraft("bot:1", "");
    expect(loadDraft("bot:1")).toBe("");
    expect(loadDraft(undefined)).toBe("");
  });

  it("restores scroll position and pinned state per chat", () => {
    saveScroll("s1", { top: 420, pinned: false });
    saveScroll("s2", { top: 9999, pinned: true });
    expect(loadScroll("s1")).toEqual({ top: 420, pinned: false });
    expect(loadScroll("s2")).toEqual({ top: 9999, pinned: true });
    expect(loadScroll("missing")).toBeNull();
  });

  it("only auto-follows near the bottom", () => {
    expect(isNearBottom(1000, 850, 200)).toBe(true);
    expect(isNearBottom(1000, 400, 200)).toBe(false);
  });

  it("Enter sends only with a fine pointer", () => {
    expect(shouldSendOnEnter(true)).toBe(true);
    expect(shouldSendOnEnter(false)).toBe(false);
  });

  it("detects multi-line composer height", () => {
    expect(isMultiline(40)).toBe(false);
    expect(isMultiline(64)).toBe(true);
  });
});
