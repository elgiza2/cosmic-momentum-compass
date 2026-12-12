import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import IntegrationRow, { IntegrationLogo, integrationDomain, logoSources } from "./integrations/IntegrationRow";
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

describe("wrong-icon fixes (visual audit Dec 12 2026)", () => {
  it("jira skips the Atlassian parent logo and uses the Jira glyph", () => {
    const jira = item({ id: "jira", app: "jira", name: "Jira", domain: "atlassian.com", pipedreamSlug: "jira", logoUrl: "https://logos.composio.dev/api/jira" });
    render(<IntegrationLogo item={jira} />);
    const src = screen.getByAltText("Jira").getAttribute("src") || "";
    expect(src).not.toContain("logos.composio.dev");
    expect(src).not.toContain("domain=atlassian.com");
  });
  it("google_analytics uses its own catalogue logo, not the generic Google G favicon", () => {
    const ga = item({ id: "google_analytics", app: "google_analytics", name: "Google Analytics", domain: "analytics.google.com", pipedreamSlug: "google_analytics", logoUrl: "https://logos.composio.dev/api/google_analytics" });
    render(<IntegrationLogo item={ga} />);
    expect(screen.getByAltText("Google Analytics")).toHaveAttribute("src", "https://logos.composio.dev/api/google_analytics");
  });
  it("lambdatest skips the Composio placeholder grid", () => {
    const lt = item({ id: "lambdatest", app: "lambdatest", name: "LambdaTest", pipedreamSlug: "lambdatest", logoUrl: "https://logos.composio.dev/api/lambdatest" });
    render(<IntegrationLogo item={lt} />);
    expect(screen.getByAltText("LambdaTest").getAttribute("src") || "").not.toContain("logos.composio.dev");
  });
  it("rejects a tiny favicon so the crisp catalogue logo wins", () => {
    const wa = item({ id: "whatsapp", app: "whatsapp", name: "WhatsApp", domain: "whatsapp.com", pipedreamSlug: "whatsapp", logoUrl: "https://logos.composio.dev/api/whatsapp" });
    render(<IntegrationLogo item={wa} />);
    const img = screen.getByAltText("WhatsApp") as HTMLImageElement;
    expect(img.getAttribute("src")).toContain("google.com/s2/favicons");
    Object.defineProperty(img, "naturalWidth", { value: 23, configurable: true });
    fireEvent.load(img);
    expect(img.getAttribute("src")).toContain("logos.composio.dev/api/whatsapp");
  });
});

describe("favicon from official website domain (owner Dec 12 03:38)", () => {
  it("unknown app uses its catalogue website domain, not a name guess", () => {
    const app = item({ id: "some_new_app", app: "some_new_app", name: "Some New App", domain: "somenewapp.example.com", pipedreamSlug: "some_new_app", logoUrl: undefined });
    expect(integrationDomain(app)).toBe("somenewapp.example.com");
    const sources = logoSources(app);
    expect(sources).toContain("https://www.google.com/s2/favicons?domain=somenewapp.example.com&sz=128");
    expect(sources).toContain("https://icons.duckduckgo.com/ip3/somenewapp.example.com.ico");
    expect(sources).toContain("https://somenewapp.example.com/favicon.ico");
  });
  it("curated domain beats parent-company catalogue domain (jira)", () => {
    const jira = item({ id: "jira", app: "jira", name: "Jira", domain: "atlassian.com", pipedreamSlug: "jira" });
    expect(integrationDomain(jira)).toBe("jira.atlassian.com");
  });
  it("no domain anywhere -> no favicon sources, letter tile only", () => {
    const app = item({ id: "mystery", app: "mystery", name: "Mystery", domain: undefined, pipedreamSlug: "mystery", logoUrl: undefined });
    expect(integrationDomain(app)).toBeUndefined();
    expect(logoSources(app).some((x) => x.includes("favicons") || x.includes("favicon.ico"))).toBe(false);
  });
  it("broken-logo apps resolve a real favicon domain (stripe/productboard/opentable)", () => {
    for (const [slug, domain] of [["stripe", "stripe.com"], ["productboard", "productboard.com"], ["open_table", "opentable.com"]] as const) {
      const app = item({ id: slug, app: slug, name: slug, domain: undefined, pipedreamSlug: slug, logoUrl: `https://logos.composio.dev/api/${slug}` });
      expect(integrationDomain(app)).toBe(domain);
      expect(logoSources(app)).toContain(`https://www.google.com/s2/favicons?domain=${domain}&sz=128`);
    }
  });
});
