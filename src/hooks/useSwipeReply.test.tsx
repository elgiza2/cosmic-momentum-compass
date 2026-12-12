import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSwipeReply } from "./useSwipeReply";

function el() {
  const div = document.createElement("div");
  document.body.appendChild(div);
  return div;
}

// Paint synchronously in tests instead of waiting for a frame.
vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { cb(0); return 1; });
vi.stubGlobal("cancelAnimationFrame", () => {});

const pointer = (type: string, x: number, y: number, target: HTMLElement) => ({
  pointerId: 1,
  pointerType: type,
  clientX: x,
  clientY: y,
  currentTarget: target,
}) as never;

describe("useSwipeReply", () => {
  afterEach(() => { cleanup(); document.body.innerHTML = ""; vi.restoreAllMocks(); });

  it("ignores mouse pointers", () => {
    const onReply = vi.fn();
    const { result } = renderHook(() => useSwipeReply(onReply));
    const target = el();
    const handlers = result.current("item-1");
    handlers.onPointerDown(pointer("mouse", 0, 0, target));
    handlers.onPointerMove(pointer("mouse", 100, 0, target));
    handlers.onPointerUp();
    expect(onReply).not.toHaveBeenCalled();
    expect(target.style.transform).toBe("");
  });

  it("translates the row while swiping right and marks it ready past 56px", () => {
    const onReply = vi.fn();
    const { result } = renderHook(() => useSwipeReply(onReply));
    const target = el();
    const handlers = result.current("item-1");
    handlers.onPointerDown(pointer("touch", 100, 50, target));
    expect(target.style.transition).toBe("none");
    handlers.onPointerMove(pointer("touch", 130, 50, target));
    expect(target.style.transform).toBe("translate3d(30px,0,0)");
    expect(target.dataset.swipeReady).toBe("false");
    handlers.onPointerMove(pointer("touch", 160, 50, target));
    expect(target.style.transform).toBe("translate3d(60px,0,0)");
    expect(target.dataset.swipeReady).toBe("true");
  });

  it("fires onReply on release after a full swipe", () => {
    const onReply = vi.fn();
    const vibrate = vi.fn();
    Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
    const { result } = renderHook(() => useSwipeReply(onReply));
    const target = el();
    const handlers = result.current("item-1");
    handlers.onPointerDown(pointer("touch", 0, 0, target));
    handlers.onPointerMove(pointer("touch", 70, 0, target));
    handlers.onPointerUp();
    expect(onReply).toHaveBeenCalledWith("item-1");
    expect(vibrate).toHaveBeenCalledWith(8); // tick when the swipe arms
    expect(target.style.transform).toBe("");
    expect(target.dataset.swipeReady).toBeUndefined();
  });

  it("does not reply for a short swipe", () => {
    const onReply = vi.fn();
    const { result } = renderHook(() => useSwipeReply(onReply));
    const target = el();
    const handlers = result.current("item-1");
    handlers.onPointerDown(pointer("touch", 0, 0, target));
    handlers.onPointerMove(pointer("touch", 30, 0, target));
    handlers.onPointerUp();
    expect(onReply).not.toHaveBeenCalled();
  });

  it("does not reply for a mostly-vertical drag", () => {
    const onReply = vi.fn();
    const { result } = renderHook(() => useSwipeReply(onReply));
    const target = el();
    const handlers = result.current("item-1");
    handlers.onPointerDown(pointer("touch", 0, 0, target));
    handlers.onPointerMove(pointer("touch", 10, 100, target));
    expect(target.style.transform).toBe("");
    handlers.onPointerUp();
    expect(onReply).not.toHaveBeenCalled();
  });

  it("rubber-bands and caps the pull and ignores leftward swipes", () => {
    const onReply = vi.fn();
    const { result } = renderHook(() => useSwipeReply(onReply));
    const target = el();
    const handlers = result.current("item-1");
    handlers.onPointerDown(pointer("touch", 200, 0, target));
    handlers.onPointerMove(pointer("touch", 400, 0, target));
    expect(target.style.transform).toBe("translate3d(88px,0,0)");
    handlers.onPointerUp();
    expect(onReply).toHaveBeenCalledWith("item-1");
    const handlers2 = result.current("item-2");
    handlers2.onPointerDown(pointer("touch", 200, 0, target));
    handlers2.onPointerMove(pointer("touch", 100, 0, target));
    expect(target.style.transform).toBe("translate3d(0px,0,0)");
    handlers2.onPointerUp();
    expect(onReply).toHaveBeenCalledTimes(1);
  });

  it("ignores moves under the 8px lock threshold", () => {
    const onReply = vi.fn();
    const { result } = renderHook(() => useSwipeReply(onReply));
    const target = el();
    const handlers = result.current("item-1");
    handlers.onPointerDown(pointer("touch", 0, 0, target));
    handlers.onPointerMove(pointer("touch", 5, 5, target));
    expect(target.style.transform).toBe("");
  });

  it("resets the row on pointer cancel without replying", () => {
    const onReply = vi.fn();
    const { result } = renderHook(() => useSwipeReply(onReply));
    const target = el();
    const handlers = result.current("item-1");
    handlers.onPointerDown(pointer("touch", 0, 0, target));
    handlers.onPointerMove(pointer("touch", 70, 0, target));
    handlers.onPointerCancel();
    expect(target.style.transform).toBe("");
    expect(onReply).not.toHaveBeenCalled();
  });

  it("does nothing on pointer up without a pointer down", () => {
    const onReply = vi.fn();
    const { result } = renderHook(() => useSwipeReply(onReply));
    const handlers = result.current("item-1");
    handlers.onPointerUp();
    expect(onReply).not.toHaveBeenCalled();
  });

  it("rubber-bands past the follow distance instead of hitting a wall", async () => {
    const { swipePull } = await import("./useSwipeReply");
    expect(swipePull(0)).toBe(0);
    expect(swipePull(40)).toBe(40);
    expect(swipePull(114)).toBe(80); // resistance after 64px
    expect(swipePull(10000)).toBe(88);
  });

  it("ignores a second finger mid-swipe", () => {
    const onReply = vi.fn();
    const { result } = renderHook(() => useSwipeReply(onReply));
    const target = el();
    const handlers = result.current("item-1");
    handlers.onPointerDown(pointer("touch", 0, 0, target));
    handlers.onPointerDown({ ...pointer("touch", 0, 0, target), pointerId: 2 } as never);
    handlers.onPointerMove({ ...pointer("touch", 200, 0, target), pointerId: 2 } as never);
    expect(target.style.transform).toBe("");
    handlers.onPointerUp({ ...pointer("touch", 200, 0, target), pointerId: 2 } as never);
    expect(onReply).not.toHaveBeenCalled();
  });
});
