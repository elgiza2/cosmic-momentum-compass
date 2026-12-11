/** @doc Content images appear with the img-fx "pixels-organic" generation
 *  effect: a WebGL pixel mosaic churns while the image loads/generates,
 *  then the image dissolves in cell-by-cell and the effect unmounts.
 *  Used for AI-generated images, chat image attachments and markdown
 *  images — never for avatars/icons/logos. Plain <img> fallback on
 *  reduced motion, load error, WebGL failure, or too many concurrent
 *  effects (each live effect holds a WebGL context). */
import { Component, lazy, Suspense, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { ImageGenerationHandle } from "img-fx";

// three + img-fx stay out of the initial bundle; they load with the first
// content image that actually reveals.
const ImageGeneration = lazy(() => import("img-fx").then((m) => ({ default: m.ImageGeneration })));

/** Cap live WebGL contexts; extra images just appear plainly. */
const MAX_ACTIVE = 6;
let activeFx = 0;

let webglOk: boolean | null = null;
function webglSupported() {
  if (webglOk !== null) return webglOk;
  try {
    const c = document.createElement("canvas");
    webglOk = !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch { webglOk = false; }
  return webglOk;
}

/** img-fx throws inside its mount effect when WebGL context creation
 *  fails; contain that so the plain image still shows. */
class FxBoundary extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFail(); }
  render() { return this.state.failed ? null : this.props.children; }
}

function reducedMotion() {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function useInView<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") { setInView(true); return; }
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setInView(true); io.disconnect(); }
    }, { rootMargin: "120px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return { ref, inView };
}

/** Shader-only "generating" placeholder (no image yet), with label content
 *  rendered above the mosaic. Falls back to a plain soft box. */
export function ImageGeneratingPlaceholder({ aspectRatio, borderRadius = 20, children }: {
  aspectRatio?: string;
  borderRadius?: number;
  children?: ReactNode;
}) {
  const { ref, inView } = useInView<HTMLDivElement>();
  const [fxFailed] = useState(false);
  const showFx = inView && !fxFailed && !reducedMotion() && webglSupported();
  return (
    <div ref={ref} className="relative h-full w-full overflow-hidden" style={{ aspectRatio, borderRadius }} role="status">
      {showFx && (
        <FxBoundary onFail={() => {}}>
        <Suspense fallback={null}>
          <ImageGeneration
            preset="pixels-organic"
            images={[]}
            borderRadius={borderRadius}
            className="absolute inset-0"
            style={{ width: "100%", height: "100%" }}
          >
            <div style={{ width: "100%", height: "100%", borderRadius }} />
          </ImageGeneration>
        </Suspense>
        </FxBoundary>
      )}
      <div className="absolute inset-0 grid place-items-center">{children}</div>
    </div>
  );
}

export interface RevealImageProps {
  src: string;
  alt: string;
  /** Classes for the underlying <img> (sizing/object-fit). */
  className?: string;
  /** Fill the (relative, aspect-sized) parent instead of natural size. */
  fill?: boolean;
  borderRadius?: number;
  onError?: () => void;
}

/** An image that materializes with the pixels-organic reveal once loaded
 *  and on screen, then settles into a plain <img> (clicks/lightbox keep
 *  working — the effect layer is pointer-events-none and unmounts). */
export function RevealImage({ src, alt, className, fill, borderRadius = 12, onError }: RevealImageProps) {
  const { ref: wrapRef, inView } = useInView<HTMLSpanElement>();
  const fxRef = useRef<ImageGenerationHandle | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [fxMounted, setFxMounted] = useState(false);
  const [done, setDone] = useState(false);
  const [plain, setPlain] = useState(false);
  const claimed = useRef(false);

  // Decide once per src whether this image gets the effect.
  useEffect(() => {
    setLoaded(false); setDone(false); setFxMounted(false);
    if (reducedMotion() || !webglSupported() || activeFx >= MAX_ACTIVE) { setPlain(true); return; }
    setPlain(false);
    activeFx += 1; claimed.current = true;
    return () => { if (claimed.current) { activeFx -= 1; claimed.current = false; } };
  }, [src]);

  const showFx = !plain && !done && inView;
  const imgVisible = plain || done;

  // Fire the reveal when the effect is mounted, the image has loaded and
  // the card is on screen. If the reveal never reports visible (CORS /
  // WebGL trouble), settle plainly instead of hiding the image forever.
  useEffect(() => {
    if (!showFx || !loaded || !fxMounted) return;
    fxRef.current?.triggerReveal({ hold: "manual" });
    const t = setTimeout(() => setDone(true), 4500);
    return () => clearTimeout(t);
  }, [showFx, loaded, fxMounted]);

  const wrapStyle: CSSProperties = fill
    ? { position: "absolute", inset: 0, display: "block", borderRadius, overflow: "hidden" }
    : { position: "relative", display: "inline-block", maxWidth: "100%", borderRadius, overflow: "hidden", lineHeight: 0 };
  const imgStyle: CSSProperties = {
    ...(fill ? { width: "100%", height: "100%", objectFit: "cover" as const, display: "block" } : {}),
    opacity: imgVisible ? 1 : 0,
    transition: "opacity 300ms ease",
  };

  return (
    <span ref={wrapRef} style={wrapStyle} data-reveal-image={done ? "done" : plain ? "plain" : "fx"}>
      <img
        src={src}
        alt={alt}
        loading="lazy"
        className={className}
        style={imgStyle}
        onLoad={() => setLoaded(true)}
        onError={() => { setPlain(true); setDone(true); onError?.(); }}
      />
      {showFx && (
        <span className="pointer-events-none absolute inset-0" aria-hidden="true">
          <FxBoundary onFail={() => { setPlain(true); setDone(true); }}>
          <Suspense fallback={null}>
            <ImageGeneration
              ref={(h: ImageGenerationHandle | null) => { fxRef.current = h; if (h) setFxMounted(true); }}
              preset="pixels-organic"
              images={[src]}
              borderRadius={borderRadius}
              className="absolute inset-0"
              style={{ width: "100%", height: "100%" }}
              onCycle={(e: { phase: string }) => {
                if (e.phase === "visible") setTimeout(() => setDone(true), 400);
              }}
            >
              <div style={{ width: "100%", height: "100%", borderRadius }} />
            </ImageGeneration>
          </Suspense>
          </FxBoundary>
        </span>
      )}
    </span>
  );
}
