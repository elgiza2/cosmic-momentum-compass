import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const settings = readFileSync(join(process.cwd(), "src/pages/ceyo/CeyoSettings.tsx"), "utf8");
const css = readFileSync(join(process.cwd(), "src/styles/plans-paywall.css"), "utf8");

describe("paywall price layout", () => {
  it("stacks the struck price above the charged price instead of one crushed row", () => {
    expect(settings).toContain('className="paywall-price paywall-price-stacked"');
    expect(settings).toContain('className="paywall-price-was"');
    expect(settings).toContain('className="paywall-price-main"');
    expect(settings).toContain('className="paywall-price-per"');
    expect(css).toContain(".ceyo-paywall .paywall-price-stacked{flex-direction:column");
    expect(css).toContain(".ceyo-paywall .paywall-price-per{white-space:nowrap}");
  });

  it("shows the per-tier intro ladder and the regular price from month four", () => {
    expect(settings).toContain('className="paywall-fine paywall-ladder"');
    expect(settings).toContain("intro: $${ladderUsd[0]} month 1, $${ladderUsd[1]} month 2, $${ladderUsd[2]} month 3, then ${regularMonthly}${per} from month 4");
    expect(settings).toContain("introLadderUsd(p.id)");
  });

  it("keeps the usage pill in flow and the discount badge readable", () => {
    expect(css).toContain(".ceyo-paywall .paywall-card-head .paywall-usage{flex:none");
    expect(css).toContain(".ceyo-paywall .paywall-discount{");
    expect(css).toContain("background:var(--pw-on-tier);color:var(--pw-tier)");
  });
});
