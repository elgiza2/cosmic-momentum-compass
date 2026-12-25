import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BOT_SHAPES } from "./botLooks";
import { BotAvatar, groupDisplayName } from "./HubParts";

describe("groupDisplayName (v29: max 3 member names)", () => {
  it("joins up to three names and caps the rest with an ellipsis", () => {
    expect(groupDisplayName(["A"])).toBe("A");
    expect(groupDisplayName(["A", "B", "C"])).toBe("A, B, C");
    expect(groupDisplayName(["A", "B", "C", "D"])).toBe("A, B, C, …");
    expect(groupDisplayName(["A", "B", "C", "D", "E"])).toBe("A, B, C, …");
  });
  it("drops blank names and falls back when none remain", () => {
    expect(groupDisplayName([" A ", "", "  ", "B"])).toBe("A, B");
    expect(groupDisplayName([], "Group chat")).toBe("Group chat");
    expect(groupDisplayName(["", " "])).toBe("");
  });
});

describe("bot shape picker avatars (create + edit share this)", () => {
  it("renders every shape distinctly with no background disc", () => {
    const { container } = render(
      <div>
        {BOT_SHAPES.map((s) => (
          <BotAvatar key={s.id} agent={{ name: s.id, color: "mono", isDefault: false }} look={{ shape: s.id, hex: "#ec4899" }} size={40} />
        ))}
      </div>,
    );
    const avatars = container.querySelectorAll(".hub-bot-avatar");
    expect(avatars).toHaveLength(BOT_SHAPES.length);
    // First four are the landing robots: lavender + aurora drawn as SVG,
    // Ceyo red + Ceyo black from brand images (owner order Dec 23, 2026).
    const drawn = [...container.querySelectorAll(".hub-bot-shape")].map((p) => p.getAttribute("data-shape"));
    expect(drawn).toEqual(["landing-lavender", "landing-aurora"]);
    const imgs = [...container.querySelectorAll(".hub-bot-img")].map((i) => i.getAttribute("src"));
    expect(imgs.slice(0, 2)).toEqual(["/brand/ceyo-char-red.webp", "/brand/ceyo-char.webp"]);
    expect(new Set(imgs).size).toBe(imgs.length);
    expect(imgs.length).toBe(BOT_SHAPES.length - 2);
  });
});

describe("chosen colour changes the robot", () => {
  it("image robots get an exact tint table per colour, none for white", () => {
    const renderHex = (hex: string) => render(<BotAvatar agent={{ name: "x", color: "mono", isDefault: false }} look={{ shape: "landing-ceyo-black", hex }} size={40} />).container.querySelector(".hub-bot-img") as HTMLElement;
    expect(renderHex("#ffffff").style.filter).toBe("");
    const pink = renderHex("#ec4899").style.filter;
    const green = renderHex("#14c96b").style.filter;
    const black = renderHex("#151515").style.filter;
    for (const f of [pink, green, black]) expect(f).toContain("cc-tint-");
  });
  it("drawn robots recolor their gradient and instances do not share ids", () => {
    const { container } = render(<div>
      <BotAvatar agent={{ name: "a", color: "mono", isDefault: false }} look={{ shape: "landing-lavender", hex: "#14c96b" }} size={40} />
      <BotAvatar agent={{ name: "b", color: "mono", isDefault: false }} look={{ shape: "landing-lavender", hex: "#ec4899" }} size={40} />
      <BotAvatar agent={{ name: "c", color: "mono", isDefault: false }} look={{ shape: "landing-aurora", hex: "#ff6a00" }} size={40} />
    </div>);
    const stops = [...container.querySelectorAll("stop")].map((n) => n.getAttribute("stop-color"));
    expect(stops).toContain("#14c96b");
    expect(stops).toContain("#ec4899");
    expect(stops).toContain("#ff6a00");
    const ids = [...container.querySelectorAll("radialGradient, linearGradient")].map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("primary bot look (signup slides + base default)", () => {
  it("renders an explicitly chosen drawn shape for the primary bot", () => {
    const { container } = render(<BotAvatar agent={{ id: "p0", name: "Ceyo", color: "mono", isDefault: true }} look={{ shape: "landing-aurora", hex: "#14c96b" }} size={40} />);
    expect(container.querySelector(".hub-bot-shape")?.getAttribute("data-shape")).toBe("landing-aurora");
    expect(container.querySelector(".ag-orb")).toBeNull();
    expect(container.querySelector(".hub-bot-img")).toBeNull();
  });
  it("renders a saved chosen drawn shape for the primary bot", () => {
    const { container } = render(<BotAvatar agent={{ id: "p1", name: "Ceyo", color: "mono", isDefault: true, look: { shape: "landing-lavender", hex: "#ec4899" } }} size={40} />);
    expect(container.querySelector(".hub-bot-shape")?.getAttribute("data-shape")).toBe("landing-lavender");
    expect(container.querySelector(".ag-orb")).toBeNull();
  });
  it("renders the device-stored signup pick for the primary bot", () => {
    window.localStorage.setItem("ceyo_bot_looks_v1", JSON.stringify({ p2: { shape: "landing-aurora", hex: "#14c96b" } }));
    try {
      const { container } = render(<BotAvatar agent={{ id: "p2", name: "Ceyo", color: "mono", isDefault: true }} size={40} />);
      expect(container.querySelector(".hub-bot-shape")?.getAttribute("data-shape")).toBe("landing-aurora");
      expect(container.querySelector(".ag-orb")).toBeNull();
    } finally { window.localStorage.removeItem("ceyo_bot_looks_v1"); }
  });
  it("untouched primary renders the base default landing-ceyo image, never the orb", () => {
    window.localStorage.removeItem("ceyo_bot_looks_v1");
    const { container } = render(<BotAvatar agent={{ id: "p3", name: "Ceyo", color: "mono", isDefault: true }} size={40} />);
    const avatar = container.querySelector(".hub-bot-avatar");
    expect(avatar?.getAttribute("data-look")).toBe("landing-ceyo");
    expect(avatar?.classList.contains("hub-primary-orb")).toBe(false);
    const img = container.querySelector(".hub-bot-img") as HTMLElement | null;
    expect(img?.getAttribute("src")).toBe("/brand/ceyo-char-red.webp");
    // #ffffff = the character's own colours: no tint filter.
    expect(img?.getAttribute("data-tint")).toBe("#ffffff");
    expect(img?.style.filter).toBe("");
    expect(container.querySelector(".ag-orb")).toBeNull();
    expect(container.querySelector(".hub-bot-shape")).toBeNull();
  });
});
