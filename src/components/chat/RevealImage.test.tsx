import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { forwardRef, useImperativeHandle } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ triggerReveal: vi.fn(), rendered: vi.fn() }));

vi.mock("img-fx", () => ({
  ImageGeneration: forwardRef(function MockImageGeneration(
    props: { preset?: string; images?: string[]; onCycle?: (e: { phase: string }) => void; children?: React.ReactNode },
    ref: React.Ref<{ triggerReveal: typeof fx.triggerReveal; element: null }>,
  ) {
    fx.rendered(props);
    useImperativeHandle(ref, () => ({
      element: null,
      triggerReveal: (opts?: { hold?: string }) => {
        fx.triggerReveal(opts);
        props.onCycle?.({ phase: "visible" });
      },
    }));
    return <div data-testid="img-fx" data-preset={props.preset}>{props.children}</div>;
  }),
}));

import { ImageGeneratingPlaceholder, RevealImage } from "./RevealImage";

class IOStub {
  constructor(private cb: IntersectionObserverCallback) {}
  observe(el: Element) {
    this.cb([{ isIntersecting: true, target: el } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
  disconnect() {}
  unobserve() {}
}

beforeEach(() => {
  vi.clearAllMocks();
  globalThis.IntersectionObserver = IOStub as unknown as typeof IntersectionObserver;
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, addEventListener() {}, removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  // jsdom has no WebGL; pretend the probe canvas succeeds.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as RenderingContext);
});

describe("RevealImage", () => {
  it("reveals with pixels-organic once loaded, then settles to a plain img", async () => {
    render(<RevealImage src="https://example.com/cat.png" alt="cat" />);
    const img = screen.getByAltText("cat");
    expect(img).toHaveStyle({ opacity: "0" });
    await waitFor(() => expect(screen.getByTestId("img-fx")).toHaveAttribute("data-preset", "pixels-organic"));
    fireEvent.load(img);
    await waitFor(() => expect(fx.triggerReveal).toHaveBeenCalledWith({ hold: "manual" }));
    await waitFor(() => expect(screen.queryByTestId("img-fx")).toBeNull());
    expect(screen.getByAltText("cat")).toHaveStyle({ opacity: "1" });
  });

  it("falls back to a plain visible img on load error and reports it", async () => {
    const onError = vi.fn();
    render(<RevealImage src="https://example.com/bad.png" alt="bad" onError={onError} />);
    fireEvent.error(screen.getByAltText("bad"));
    expect(onError).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByAltText("bad")).toHaveStyle({ opacity: "1" }));
    expect(screen.queryByTestId("img-fx")).toBeNull();
  });

  it("skips the effect entirely under reduced motion", () => {
    window.matchMedia = ((q: string) => ({
      matches: true, media: q, addEventListener() {}, removeEventListener() {},
    })) as unknown as typeof window.matchMedia;
    render(<RevealImage src="https://example.com/cat.png" alt="cat" />);
    expect(screen.queryByTestId("img-fx")).toBeNull();
    expect(screen.getByAltText("cat")).toHaveStyle({ opacity: "1" });
  });

  it("generating placeholder runs the shader with no image pool", async () => {
    render(
      <ImageGeneratingPlaceholder aspectRatio="1 / 1">
        <span>Making your image…</span>
      </ImageGeneratingPlaceholder>,
    );
    expect(screen.getByText("Making your image…")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("img-fx")).toBeInTheDocument());
    expect(fx.rendered).toHaveBeenCalledWith(expect.objectContaining({ preset: "pixels-organic", images: [] }));
  });
});
