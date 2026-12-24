import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DOCS, docPath } from "./catalogue";
import { docsHead, docsRouteComponent } from "./DocsRoute";

// Regression guard: a docs route must never import the SPA shell. When
// legal pages mounted SpaMount over the static document, an app boot/chunk
// failure replaced the policy with "Something went wrong" (live /refund,
// fixed for legal in rootfix Dec 24). Docs pages had the same pattern.
// If any module in this import graph pulls in spaMount again, this mock
// throws at import time and the whole file fails.
vi.mock("@/lib/spaMount", () => {
  throw new Error("docs pages must not import the SPA shell");
});

describe("docsRouteComponent (static trust surface)", () => {
  afterEach(cleanup);

  it.each(DOCS.map((d) => d.slug))(
    "renders docs/%s as static content with one h1",
    (slug) => {
      const Route = docsRouteComponent(slug === "overview" ? undefined : slug);
      const { container } = render(<Route />);
      expect(container.querySelectorAll("h1")).toHaveLength(1);
      expect(container.textContent).not.toContain("Something went wrong");
      expect(container.querySelector(".cx-md")).toBeTruthy();
      expect(container.querySelector('a[href="/"]')).toBeTruthy();
      const nav = screen.getByLabelText("Docs topics");
      expect(
        nav.querySelector(`a[href="${docPath(slug)}"][aria-current="page"]`),
      ).toBeTruthy();
    },
  );

  it("unknown slug renders the static not-found doc, no app error screen", () => {
    const Route = docsRouteComponent("no-such-page");
    const { container } = render(<Route />);
    expect(
      screen.getByRole("heading", { name: "Page not found" }),
    ).toBeTruthy();
    expect(container.textContent).not.toContain("Something went wrong");
    const head = docsHead("no-such-page");
    expect(head.meta).toContainEqual({
      name: "robots",
      content: "noindex, nofollow",
    });
    expect(head.links).toEqual([
      { rel: "canonical", href: "https://ceyo.si/docs" },
    ]);
  });

  it.each(DOCS.map((d) => d.slug))(
    "head for docs/%s carries self canonical on ceyo.si",
    (slug) => {
      const head = docsHead(slug === "overview" ? undefined : slug);
      expect(head.links).toEqual([
        { rel: "canonical", href: `https://ceyo.si${docPath(slug)}` },
      ]);
      expect(head.meta).toContainEqual({
        property: "og:url",
        content: `https://ceyo.si${docPath(slug)}`,
      });
    },
  );
});
