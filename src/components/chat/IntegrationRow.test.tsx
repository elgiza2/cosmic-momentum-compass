import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import IntegrationRow, { IntegrationLogo } from "./integrations/IntegrationRow";
import type { Integration } from "@/lib/integrationsData";

const item = (over: Partial<Integration> = {}): Integration => ({
  id: "gmail", app: "Gmail", name: "Gmail", description: "Email from Google",
  domain: "gmail.com", pipedreamSlug: "gmail", ...over,
} as Integration);

describe("IntegrationLogo", () => {
  it("shows the first letter while loading and the brand image", () => {
    render(<IntegrationLogo item={item()} />);
    expect(screen.getByText("G")).toBeInTheDocument();
    const img = screen.getByAltText("Gmail");
    expect(img).toHaveAttribute("src", "https://cdn.simpleicons.org/gmail");
  });
  it("sizes the logo", () => {
    const { container } = render(<IntegrationLogo item={item()} size={24} />);
    const span = container.firstChild as HTMLElement;
    expect(span.style.width).toBe("24px");
    expect(span.style.height).toBe("24px");
  });
  it("falls back to the next source on image error", () => {
    render(<IntegrationLogo item={item()} />);
    const img = screen.getByAltText("Gmail");
    fireEvent.error(img);
    expect(img).toHaveAttribute("src", "https://www.google.com/s2/favicons?domain=gmail.com&sz=128");
  });
});

describe("full-bleed brand icons", () => {
  it("facebook fills the whole tile edge-to-edge, no white frame", () => {
    const fb = item({ id: "facebook", app: "facebook", name: "Facebook", domain: "facebook.com", pipedreamSlug: "facebook" });
    const { container } = render(<IntegrationLogo item={fb} size={40} />);
    const tile = container.firstChild as HTMLElement;
    const img = screen.getByAltText("Facebook");
    expect(tile.dataset.fullBleed).toBe("true");
    expect(tile.style.background).toBe("transparent");
    expect(tile.style.boxShadow).toBe("none");
    expect(img.style.width).toBe("100%");
    expect(img.style.height).toBe("100%");
    expect(img.style.objectFit).toBe("cover");
    // square app icon source first, not a padded glyph
    expect(img.getAttribute("src")).toContain("google.com/s2/favicons?domain=facebook.com");
  });
  it("glyph brands keep the padded white tile", () => {
    const { container } = render(<IntegrationLogo item={item()} size={40} />);
    const tile = container.firstChild as HTMLElement;
    const img = screen.getByAltText("Gmail");
    expect(tile.dataset.fullBleed).toBeUndefined();
    expect(img.style.objectFit).toBe("contain");
  });
});

describe("IntegrationRow", () => {
  it("renders name and description", () => {
    render(<IntegrationRow item={item()} connected={false} busy={false} onOpen={() => {}} />);
    expect(screen.getByText("Gmail")).toBeInTheDocument();
    expect(screen.getByText("Email from Google")).toBeInTheDocument();
  });
  it("calls onOpen when clicked", () => {
    const onOpen = vi.fn();
    render(<IntegrationRow item={item()} connected={false} busy={false} onOpen={onOpen} />);
    fireEvent.click(screen.getByRole("button", { name: "Gmail" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
  it("shows a check when connected", () => {
    const { container } = render(<IntegrationRow item={item()} connected busy={false} onOpen={() => {}} />);
    expect(container.querySelector(".text-primary")).not.toBeNull();
  });
  it("shows a spinner when busy", () => {
    const { container } = render(<IntegrationRow item={item()} connected={false} busy onOpen={() => {}} />);
    expect(container.querySelector(".animate-spin")).not.toBeNull();
  });
  it("has a minimum height of 60px", () => {
    render(<IntegrationRow item={item()} connected={false} busy={false} onOpen={() => {}} />);
    expect(screen.getByRole("button", { name: "Gmail" })).toHaveStyle({ minHeight: "60px" });
  });
});
