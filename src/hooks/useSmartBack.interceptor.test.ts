import { afterEach, describe, expect, it, vi } from "vitest";
import { registerBackInterceptor, runBackInterceptors, __resetNavStackForTests } from "./useSmartBack";

afterEach(() => __resetNavStackForTests());

describe("hardware back interceptors (preview shell inner stack)", () => {
  it("consumes back only when an interceptor handles it, newest first", () => {
    expect(runBackInterceptors()).toBe(false);
    const calls: string[] = [];
    const off1 = registerBackInterceptor(() => { calls.push("outer"); return false; });
    const off2 = registerBackInterceptor(() => { calls.push("inner"); return true; });
    expect(runBackInterceptors()).toBe(true);
    expect(calls).toEqual(["inner"]);
    off2();
    expect(runBackInterceptors()).toBe(false);
    expect(calls).toEqual(["inner", "outer"]);
    off1();
    expect(runBackInterceptors()).toBe(false);
  });
  it("a throwing interceptor does not trap back", () => {
    registerBackInterceptor(() => { throw new Error("boom"); });
    expect(runBackInterceptors()).toBe(false);
  });
});

describe("hardware back double-tap", () => {
  it("second press inside 350ms is consumed, not passed to route back/exit", () => {
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    let calls = 0;
    registerBackInterceptor(() => { calls++; return true; });
    expect(runBackInterceptors()).toBe(true);
    now += 100;
    expect(runBackInterceptors()).toBe(true);
    expect(calls).toBe(1);
    now += 400;
    expect(runBackInterceptors()).toBe(true);
    expect(calls).toBe(2);
    vi.restoreAllMocks();
  });
});
