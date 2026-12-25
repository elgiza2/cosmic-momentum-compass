import { describe, expect, it } from "vitest";
import { previewBridge } from "./PreviewShellPage";

describe("preview shell bridge (Hamza's file itself as UI)", () => {
  it("opens the file's inner app and wires real actions, no mock money/auth", () => {
    const b = previewBridge("home");
    expect(b).toContain("appOpen");
    expect(b).toContain("action:'send'");
    expect(b).toContain("app.pay26=app.payNow");
    expect(b).toContain("/settings/plans?real=1");
    expect(b).toContain("action:'signOut'");
    expect(b).not.toContain("authCode");
  });
});
