import { describe, expect, it } from "vitest";
import { isAllowedRealPath, previewBridge, routineSchedule } from "./PreviewShellPage";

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
  it("overrides every mock 26-control and zeroes mock earn/plan/usage", () => {
    const b = previewBridge("home");
    for (const fn of ["addPasskey26","linkPhone26","finishLinkPhone26","botEmail26","finishAddVault","saveEditBot","signOutDevice26","deleteFile26","finishDeleteFile26","deleteVaultItem"])
      expect(b).toContain(`app.${fn}=`);
    expect(b).toContain("S.earn={earned:0,signups:0,paid:0}");
    expect(b).toContain('S.plan="free"');
    expect(b).toContain('S.subPlan="Free"');
    expect(b).not.toContain("msgs[msgs.length-1]");
    expect(b).toContain("__tappedMsg");
    expect(b).toContain("signOutDevice|signOutOthers");
    expect(b).toContain("e.source!==parent");
    // Bridge must be syntactically valid JS (parse only, never run here).
    expect(() => new Function(b.replace(/^<script>/, "").replace(/<\/script>$/, ""))).not.toThrow();
  });
  it("openReal allowlist only permits internal real pages", () => {
    expect(isAllowedRealPath("/settings/plans?real=1")).toBe(true);
    expect(isAllowedRealPath("/settings/gift-cards?real=1")).toBe(true);
    expect(isAllowedRealPath("https://evil.example/settings/plans")).toBe(false);
    expect(isAllowedRealPath("//evil.example")).toBe(false);
    expect(isAllowedRealPath("/settings/plans/../../auth")).toBe(false);
    expect(isAllowedRealPath("/admin")).toBe(false);
    expect(isAllowedRealPath(undefined)).toBe(false);
  });
  it("routine schedule honours the chosen when", () => {
    const now = new Date("2026-12-26T10:00:00"); // Saturday
    expect(routineSchedule("Every hour", now).intervalHours).toBe(1);
    const mon = routineSchedule("Every Monday · 9:00 AM", now);
    expect(mon.intervalHours).toBe(168);
    expect(new Date(mon.nextRunAt).getDay()).toBe(1);
    const wd = routineSchedule("Weekdays · 9:00 AM", now);
    expect([0, 6]).not.toContain(new Date(wd.nextRunAt).getDay());
    expect(new Date(routineSchedule("Every day · 6:00 PM", now).nextRunAt).getHours()).toBe(18);
  });
});
