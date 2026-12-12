import { beforeEach, describe, expect, it, vi } from "vitest";
import { backToPrevious, __resetNavStackForTests } from "./useSmartBack";

describe("backToPrevious", () => {
  beforeEach(() => { sessionStorage.clear(); __resetNavStackForTests(); vi.restoreAllMocks(); });
  it("returns to the actual previous in-app page when history exists", () => {
    sessionStorage.setItem("megsy:nav-depth", "2");
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    const fallback = vi.fn();
    backToPrevious(fallback);
    expect(back).toHaveBeenCalledTimes(1);
    expect(fallback).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("megsy:nav-depth")).toBe("1");
  });
  it("uses the safe fallback when there is no in-app history", () => {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    const fallback = vi.fn();
    backToPrevious(fallback);
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(back).not.toHaveBeenCalled();
  });
});

describe("backToPrevious double-tap guard", () => {
  beforeEach(() => { sessionStorage.clear(); __resetNavStackForTests(); vi.restoreAllMocks(); });
  it("ignores a second tap from the same screen", () => {
    sessionStorage.setItem("megsy:nav-depth", "3");
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    const fallback = vi.fn();
    backToPrevious(fallback);
    backToPrevious(fallback);
    expect(back).toHaveBeenCalledTimes(1);
    expect(fallback).not.toHaveBeenCalled();
  });
});
