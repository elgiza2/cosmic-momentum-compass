import { describe, expect, it } from "vitest";
import { chatDiag } from "./chatDiag";

describe("chatDiag", () => {
  it("classifies no-keys, provider and usage failures", () => {
    expect(chatDiag(new Error("AI is not configured: no provider keys"))).toContain("diag: ai_not_configured");
    expect(chatDiag(new Error("Something went wrong [provider 400: bad tool schema]"))).toContain("diag: provider_400");
    expect(chatDiag(new Error("Could not check usage. Please try again later."))).toContain("diag: usage_check");
  });
  it("redacts bearer tokens and caps length", () => {
    const out = chatDiag(new Error(`fetch failed Bearer abcdefghijklmnopqrstuvwxyz ${"x".repeat(500)}`));
    expect(out).not.toContain("abcdefghijklmnopqrstuvwxyz");
    expect(out.length).toBeLessThan(260);
  });
});
