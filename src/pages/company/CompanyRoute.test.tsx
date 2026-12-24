import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COMPANY_PAGES, type CompanySlug } from "./CompanyPages";
import { companyHead, companyRouteComponent } from "./CompanyRoute";

// Regression guard: a company route must never import the SPA shell. When
// legal pages mounted SpaMount over the static document, an app boot/chunk
// failure replaced the policy with "Something went wrong" (live /refund,
// fixed for legal in rootfix Dec 24). Company pages had the same pattern.
// If any module in this import graph pulls in spaMount again, this mock
// throws at import time and the whole file fails.
vi.mock("@/lib/spaMount", () => {
  throw new Error("company pages must not import the SPA shell");
});

const SLUGS = Object.keys(COMPANY_PAGES) as CompanySlug[];

describe("companyRouteComponent (static trust surface)", () => {
  afterEach(cleanup);

  it.each(SLUGS)(
    "renders /%s as static content with one h1 and plain links",
    (slug) => {
      const Route = companyRouteComponent(slug);
      const { container } = render(<Route />);
      expect(container.querySelectorAll("h1")).toHaveLength(1);
      expect(container.textContent).not.toContain("Something went wrong");
      expect(container.querySelector('a[href="/"]')).toBeTruthy();
      expect(
        container.querySelector(`a[href="/${slug}"][aria-current="page"]`),
      ).toBeTruthy();
      expect(screen.getAllByText(/Free to start, no card/)[0]).toBeTruthy();
      expect(container.textContent).not.toMatch(/\btokens?\b|3-day|3 day/i);
    },
  );

  it.each(SLUGS)(
    "head for /%s carries self canonical and og:url on ceyo.si",
    (slug) => {
      const head = companyHead(slug);
      expect(head.links).toEqual([
        { rel: "canonical", href: `https://ceyo.si/${slug}` },
      ]);
      expect(head.meta).toContainEqual({
        property: "og:url",
        content: `https://ceyo.si/${slug}`,
      });
      expect(head.meta).toContainEqual({
        title: `${COMPANY_PAGES[slug].title} — Ceyo`,
      });
      expect(head.meta).toContainEqual({
        name: "description",
        content: COMPANY_PAGES[slug].description,
      });
    },
  );
});
