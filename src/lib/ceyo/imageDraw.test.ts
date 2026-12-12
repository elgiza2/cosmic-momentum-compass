import { describe, expect, it } from "vitest";
import { aspectOf, imagePromptBlocked, sanitizeSvg, svgMediaPayload } from "./imageDraw";

describe("imageDraw", () => {
  it("blocks sexual content involving minors, allows normal art", () => {
    expect(imagePromptBlocked("nude child portrait")).toBe(true);
    expect(imagePromptBlocked("طفل عاري")).toBe(true);
    expect(imagePromptBlocked("a cat astronaut, pink poster")).toBe(false);
    expect(imagePromptBlocked("ارسم قطة لطيفة")).toBe(false);
  });
  it("sanitizes model SVG", () => {
    const out = sanitizeSvg('<svg onload="x()"><script>alert(1)</script><a href="https://evil.example"><circle r="9"/></a><rect fill="url(https://evil.example/x)"/></svg>');
    expect(out).toContain("<circle");
    expect(out).not.toContain("script");
    expect(out).not.toContain("onload");
    expect(out).not.toContain("evil.example");
    expect(out).toContain("viewBox");
    expect(sanitizeSvg("not svg")).toBeNull();
  });
  it("builds completed media payload + aspect fallback", () => {
    const p = svgMediaPayload("cat", "<svg></svg>", "svg-1");
    expect(p.type).toBe("megsy.media");
    expect(p.urls[0]).toContain("data:image/svg+xml");
    expect(aspectOf("9:16")).toBe("9:16");
    expect(aspectOf("bad")).toBe("1:1");
  });
});
