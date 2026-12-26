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

describe("shell audit fixes dec26", () => {
  it("bottom safe-area + scoped copy + deferred initial stack", async () => {
    const { agentColorForPreviewHex, initialParamsFromLocation } = await import("./PreviewShellPage");
    const b = previewBridge("library", 28, 18, { id: "bot1" });
    expect(b).toContain("BOTTOM_INSET=18");
    expect(b).toContain("--ceyo-bottom:");
    expect(b).toContain(".composerWrap{padding-bottom:calc(12px + var(--ceyo-bottom))!important}");
    expect(b).toContain("app.ceyo.si");
    expect(b).toContain("[contenteditable]");
    expect(b).toContain("__ceyoInitialApplied");
    expect(b).not.toContain("S.bots.find(function(b){return b.primary})");
    expect(() => new Function(b.replace(/^<script>/, "").replace(/<\/script>$/, ""))).not.toThrow();
    expect(agentColorForPreviewHex("#9159fe")).toBe("aurora");
    expect(agentColorForPreviewHex("#00bca6")).toBe("mint");
    expect(agentColorForPreviewHex("#15100e")).toBe("mono");
    expect(initialParamsFromLocation("/settings/apps/gmail", "")).toEqual({ params: { id: "gmail" } });
    expect(initialParamsFromLocation("/", "?chat=bot:abc")).toEqual({ screen: "chat", params: { id: "abc" } });
  });
});

describe("QA dec26: session / onboarding / work persistence", () => {
  it("bridge never clears shared localStorage (session + welcome-seen + drafts live there)", () => {
    const b = previewBridge("home");
    expect(b).not.toContain(".localStorage.clear");
    expect(b).toContain("__ceyoOwner");
    expect(b).toContain("S.drafts={};S.threads={}");
    // optimistic user bubbles survive a server thread refresh
    expect(b).toContain("incoming.concat(local)");
    // failed send restores the draft
    expect(b).toContain("m.kind==='draft'");
    expect(() => new Function(b.replace(/^<script>/, "").replace(/<\/script>$/, ""))).not.toThrow();
  });
});

describe("QA dec26: canned replies / mock data / fake computer / timestamps", () => {
  it("wires only after the inner app finished parsing (later preview scripts re-define sendMsg with canned replies)", () => {
    const b = previewBridge("home");
    expect(b).toContain("app.document.readyState==='loading'");
    expect(b).not.toContain("setTimeout(function(){clearInterval(iv)}");
    // canned generators + seeded thread/timestamp fabrication neutralised
    expect(b).toContain("botReply=function()");
    expect(b).toContain("reply26=function()");
    expect(b).toContain("thread=function(id){if(!S.threads[id])S.threads[id]=[];return S.threads[id]}");
    // mock UI hidden until wired; optimistic bubble carries a real ts
    expect(b).toContain("el.style.visibility='hidden'");
    expect(b).toContain("ts:Date.now()");
    expect(() => new Function(b.replace(/^<script>/, "").replace(/<\/script>$/, ""))).not.toThrow();
  });
  it("mock state cannot survive a failed/absent parent read", () => {
    const b = previewBridge("home");
    expect(b).toContain("S.passkeys='+JSON.stringify(d.passkeys||[])");
    expect(b).toContain("S.usagePct='+JSON.stringify");
    expect(b).toContain("__realRefCode");
    expect(b).toContain("S.toolPerm={}");
    expect(b).toContain("S.usagePct=0;S.refCode=null");
  });
  it("computer screen is the verified real session, never a timer fake", () => {
    const b = previewBridge("home");
    expect(b).toContain("action:'computer'");
    expect(b).toContain("screens.computer=computerScreen");
    expect(b).toContain("Bot computer live view");
    expect(b).toContain("No computer session is running");
    expect(b).not.toContain("compSet(\"starting\"");
    expect(b).not.toContain("compDesk");
  });
  it("thread messages keep their persisted timestamps", async () => {
    const { shellMessagesFromEvents } = await import("./PreviewShellPage");
    const msgs = shellMessagesFromEvents([
      { id: "1", type: "user.message", at: "2026-12-20T09:15:00.000Z", content: [{ text: "hi" }] },
      { id: "2", type: "agent.message", at: "2026-12-20T09:16:30.000Z", parts: [{ type: "text", text: "hello" }, { type: "tool", text: "x" }] },
      { id: "3", type: "agent.message", parts: [{ type: "text", text: "no time" }] },
      { id: "4", type: "session.status_idle" },
    ]);
    expect(msgs).toEqual([
      { id: "1", from: "user", text: "hi", ts: Date.parse("2026-12-20T09:15:00.000Z") },
      { id: "2", from: "bot", text: "hello", ts: Date.parse("2026-12-20T09:16:30.000Z") },
      { id: "3", from: "bot", text: "no time" },
    ]);
  });
});
