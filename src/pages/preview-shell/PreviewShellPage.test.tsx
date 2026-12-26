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
    expect(b).toContain(".composerWrap{padding-bottom:calc(12px + var(--ceyo-bottom))!important;bottom:var(--ceyo-kb,0px)!important}");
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

describe("backend-real + back/history dec26", () => {
  it("bridge injection cannot be corrupted by $' in the bridge (auto-top-up amount)", async () => {
    const { injectPreviewBridge } = await import("./PreviewShellPage");
    const b = previewBridge("home");
    expect(b).toContain("$'+m[1]");
    const html = injectPreviewBridge("<html><body>app</body></html>", b);
    // The whole bridge survives verbatim and still parses.
    expect(html).toContain(b);
    expect(html.endsWith("</body></html>")).toBe(true);
    expect(() => new Function(b.replace(/^<script>/, "").replace(/<\/script>$/, ""))).not.toThrow();
    expect(injectPreviewBridge("<p>x</p>", "<script>1</script>")).toBe("<p>x</p><script>1</script>");
  });
  it("bridge owns back/history: depth entries, dedupe, overlay-first, settings return, delete resets home", () => {
    const b = previewBridge("library", 0, 0, { id: "b1" });
    for (const token of ["ceyoDepth", "app.back=function", "action:'navState'", "__fromSettings",
      "resetHome()", "lastOverlay", "forwardStack", "backToSettings17", "swallowNextClick=false",
      "e.key!=='Escape'", "m.kind==='back'"])
      expect(b).toContain(token);
    // UI back traverses history instead of only popping the stack.
    expect(b).toContain("app.history.back()");
    expect(() => new Function(b.replace(/^<script>/, "").replace(/<\/script>$/, ""))).not.toThrow();
  });
  it("remaining mock inline handlers are intercepted to real actions", () => {
    const b = previewBridge("home");
    for (const a of ["skillDelete", "notifToggle", "langSave", "payoutMethod", "permMode", "usageAlerts"])
      expect(b).toContain(`action:'${a}'`);
    expect(b).toContain("uploadLibrary26(m[1])");
    expect(b).toContain("clearFakeDictation");
    expect(b).not.toContain('toast("Sent")');
  });
});

describe("phone audit dec26: bridge/UI fixes", () => {
  it("system back: guard entry at root, cx/emoji/sel overlays, debounce, delete collapse, null-state, appearance return", () => {
    const b = previewBridge("home", 28, 18, {}, 0, 0);
    for (const token of ["ceyoGuard", "installGuard()", "collapsingHome", "ceyoGen", "backBusyUntil",
      "'#msgMenuWrap'", "'#emojiWrap'", "'#selToolbar'", "closeCxSheet19", "emojiBack18", "closeSelToolbar18",
      "sheet:appearance", "openSheet(\"account\")", "overlayNow()||lastOverlay", "target==null"])
      expect(b).toContain(token);
    expect(() => new Function(b.replace(/^<script>/, "").replace(/<\/script>$/, ""))).not.toThrow();
  });
  it("dialog revived, approval buttons un-collapsed, silent buttons toast", () => {
    const b = previewBridge("home");
    expect(b).toContain("app.dialog=app.v15Dialog");
    expect(b).toContain(".approveBtns button{width:100%!important");
    expect(b).toContain("min-height:48px!important");
    expect(b).toContain("b.classList.remove('v25back')");
    for (const t of ["Name your Bot first", "Write your feedback first", "Paste something to remember first",
      "Payouts open after your first referral earning", "Pick at least two Bots"])
      expect(b).toContain(t);
  });
  it("keyboard, safe-area once, 100vh, touch, copy, zoom, overscroll", () => {
    const b = previewBridge("home", 28, 18);
    for (const token of ["visualViewport", "--ceyo-kb", "html.ceyo-kb .composerWrap",
      "envInside()", "measuredInsets.top-env.top", "#phone{height:100vh!important;height:100dvh!important}",
      "min-width:44px!important;min-height:44px!important", "input,textarea,select{font-size:16px!important}",
      "overscroll-behavior:contain!important", "overscroll-behavior:none!important",
      "[contenteditable] *{user-select:text!important", "-webkit-touch-callout:default!important",
      "kind==='viewport'", "__ceyoApplyInsets"])
      expect(b).toContain(token);
    // copy restriction is no longer host/width sampled
    expect(b).not.toContain("window.innerWidth<=860");
    expect(b).not.toContain("addEventListener('copy'");
  });
  it("mock data cannot render: cards/pages/approval/routine/vault honest, invites zero", () => {
    const b = previewBridge("home");
    expect(b).toContain("chatCards=function(){return \"\"}");
    expect(b).toContain("screen==='pages'||screen==='notif'");
    expect(b).toContain("No approval is waiting");
    expect(b).toContain("app.routineDetail=function");
    expect(b).toContain("app.vaultItems26=function(){return ev('S.vaultItems')||[]}");
    expect(b).toContain("S.invitesLeft=0");
    expect(b).not.toContain("S.invitesLeft=20");
    expect(b).toContain("action:'share'");
    expect(b).toContain("action:'copy'");
    expect(b).not.toContain("navigator.share({title:'Ceyo',url:link}).catch(function(){})");
  });
});

// Guards the approvals wiring: real pending rows in, decision by
// request id out, no fake Gmail card/detail, no optimistic clear/Undo.
describe("approvals dec26: pending agent_action_requests in the shell", () => {
  it("loads real approvals and decides by id, never by chat sentence alone", () => {
    const b = previewBridge("home");
    // applyData carries the parent's safe projection; S.approval (the
    // file's mock decision string) stays null.
    expect(b).toContain("S.approvals=");
    expect(b).toContain("S.approvalsError=");
    expect(b).toContain("S.approval=null");
    // Decision posts the exact request id; busy state, no optimistic clear.
    expect(b).toContain("approvalId:target.id");
    expect(b).toContain("app.__approvalBusy");
    expect(b).not.toContain("S.approval=null;save();render()");
    // Real card + detail replace the hardcoded Gmail mock.
    expect(b).toContain("screensA.approvalDetail=");
    expect(b).toContain("app.chatCards=function");
    expect(b).toContain("No pending approval");
    expect(b).toContain("Expires in");
    expect(b).not.toContain("send an email via Gmail to your team");
    // Refresh channel from the parent (poll / post-decision).
    expect(b).toContain("m.kind==='approvals'");
    // Load failure is honest, not "none pending".
    expect(b).toContain("Approvals unavailable");
    expect(() => new Function(b.replace(/^<script>/, "").replace(/<\/script>$/, ""))).not.toThrow();
  });
});

describe("vault + dataSharing + cookie reserve dec26", () => {
  it("saveSecret really stores the key: vaultSecretAdd, input cleared, masked toast", async () => {
    const b = previewBridge("home");
    expect(b).toContain("action:'vaultSecretAdd'");
    expect(b).toContain("if(el)el.value=''");
    expect(b).not.toContain("detail:'Saved key");
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const src = readFileSync(join(process.cwd(), "src/pages/preview-shell/PreviewShellPage.tsx"), "utf8");
    expect(src).toContain('case "vaultSecretAdd"');
    expect(src).toContain('kind: "api_key"');
    expect(src).toContain("Key saved to vault (${saved.masked})");
    expect(src).not.toContain("the key itself is not stored in Vault");
    // dataSharing opt-out mirrored where observability/client reads it.
    expect(src).toContain('localStorage.setItem("ceyo_data_sharing", preview.dataSharing === false ? "off" : "on")');
    expect(src).toContain('localStorage.setItem("ceyo_data_sharing", m.on ? "on" : "off")');
    // Cookie banner height reserved in the shell frame (vh + dvh).
    expect(src).toContain("height:calc(100vh - var(--ceyo-cookie-banner-h,0px))");
    expect(src).toContain("height:calc(100dvh - var(--ceyo-cookie-banner-h,0px))");
  });
});
