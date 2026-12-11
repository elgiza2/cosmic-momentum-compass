/** @doc MetalWord — brand wordmark rendered with metal-fx MetalText (liquid
 *  metal reflection, no cursor light). Lazy-loads metal-fx; plain silver
 *  text fallback for reduced motion / no canvas / while loading. */
import { lazy, Suspense, useEffect, useState } from "react";
import { cn } from "@/lib/utils";

const MetalTextLazy = lazy(async () => {
  const fx = await import("metal-fx");
  fx.setCursorLightConfig({ cursor: false });
  return { default: fx.MetalText };
});

export interface MetalWordProps {
  children?: string;
  /** px font size of the wordmark */
  size?: number;
  weight?: number;
  /** base colour the metal composites over */
  color?: string;
  theme?: "dark" | "light" | "auto";
  className?: string;
}

function useMetalOk() {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    try {
      const c = document.createElement("canvas");
      if (!c.getContext("webgl2") && !c.getContext("webgl")) return;
    } catch {
      return;
    }
    setOk(true);
  }, []);
  return ok;
}

export function MetalWord({
  children = "Ceyo",
  size = 19,
  weight = 900,
  color = "#E2E2E2",
  theme = "auto",
  className,
}: MetalWordProps) {
  const ok = useMetalOk();
  const plain = (
    <span
      className={cn("brand-word", className)}
      style={{
        fontSize: size,
        fontWeight: weight,
        letterSpacing: "-0.02em",
        lineHeight: 1.2,
        ...(theme === "light"
          ? { background: "none", color: "#23262d", WebkitTextFillColor: "#23262d" }
          : {}),
      }}
    >
      {children}
    </span>
  );
  if (!ok) return plain;
  return (
    <Suspense fallback={plain}>
      <MetalTextLazy
        font={`${weight} ${size}px/1.2 Inter, sans-serif`}
        color={color}
        strength={0.9}
        theme={theme}
        className={className}
      >
        {children}
      </MetalTextLazy>
    </Suspense>
  );
}
