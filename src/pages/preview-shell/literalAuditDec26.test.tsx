import { describe, expect, it } from "vitest";
import { isAllowedRealPath, previewBridge } from "./PreviewShellPage";

describe("literal audit Dec 26 regressions", () => {
  it("Erase computer dispatches to erase, not reset", () => {
    const b = previewBridge("home");
    expect(b).toContain("app.computerAction26=function(kind){if(kind==='erase')app.eraseComputerConfirm();else app.resetComputerConfirm()}");
    expect(b).not.toContain("app.computerAction26=app.resetComputerConfirm");
  });
  it("permission rules (incl. Never) are populated and removable for real", () => {
    const b = previewBridge("home");
    expect(b).toContain("kind:'never'");
    expect(b).toContain("action:'permRuleRemove',kind:pr.kind||'never'");
    expect(b).not.toContain('toast("That rule is not available here")');
  });
  it("gift buy/redeem intent survives to the real gift page", () => {
    const b = previewBridge("home");
    expect(b).toContain("/settings/gift-cards?real=1&tab=buy&tier=");
    expect(b).toContain("/settings/gift-cards?real=1&tab=redeem");
    expect(isAllowedRealPath("/settings/gift-cards?real=1&tab=redeem&code=CEYO-ABCDE-23456")).toBe(true);
  });
  it("file upload is size-capped in the bridge", () => {
    expect(previewBridge("home")).toContain("file.size>10*1024*1024");
  });
});
