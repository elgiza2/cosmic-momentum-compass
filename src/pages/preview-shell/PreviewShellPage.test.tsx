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
  it("wires the remaining 15% for real and never simulates a provider", () => {
    const b = previewBridge("home", 28);
    for (const a of ["passkeyAdd","passkeyDelete","textingLink","textingUnlink","permMode","permRuleAdd","autoTopup","computerReset","computerErase","deviceSignOut","deviceSignOutOthers","voiceMute","connectApp","disconnectApp","vaultAdd","memoryImport"])
      expect(b).toContain(`action:'${a}'`);
    expect(b).toContain("Texting by SMS/RCS is not available yet");
    expect(b).toContain("Bot email is not available yet");
    expect(b).not.toContain("Preview: passkey added");
    expect(b).not.toContain("Preview: phone linked");
    // no old-page fallbacks except payment plans/gift + delete-account safety
    expect(b).not.toContain("/settings/apps?real=1");
    expect(b).not.toContain("/settings/vault?real=1");
    expect(b).not.toContain("/settings/devices?real=1");
    expect(b).not.toContain("/settings/permissions?real=1");
    expect(b).not.toContain("/settings/computer?real=1");
  });
  it("pushes phone UI below the status bar (safe-area top inset)", () => {
    const b = previewBridge("home", 28);
    expect(b).toContain("TOP_INSET=28");
    expect(b).toContain("--ceyo-top:");
    expect(b).toContain("padding-top:calc(14px + var(--ceyo-top))!important");
  });
});
