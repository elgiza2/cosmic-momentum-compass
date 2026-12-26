import { describe, expect, it } from "vitest";
import { parsePreviewSettings, coreSkillsDisabledTools, permissionDecision, matchRule, usageAlertThreshold, autoTopupDecision } from "./previewSettings";

const s = (preview: unknown) => parsePreviewSettings({ preview });
describe("previewSettings consumers", () => {
  it("defaults mirror the shell", () => {
    const d = s({});
    expect(d.autoReview).toBe("on"); expect(d.dataSharing).toBe(true);
    expect(d.usageAlerts).toBe(true); expect(d.notif).toBe(false);
  });
  it("core skill display name off -> its tools disabled, per bot only", () => {
    const st = s({ coreSkills: { b1: { Browser: false, Memory: true, Bogus: false } } });
    expect(coreSkillsDisabledTools(st, "b1").has("browser")).toBe(true);
    expect(coreSkillsDisabledTools(st, "b1").has("remember")).toBe(false);
    expect(coreSkillsDisabledTools(st, "b2").size).toBe(0);
    expect(coreSkillsDisabledTools(st, null).size).toBe(0);
  });
  it("never > alwaysAsk > allow > everything; sensitive never auto-runs", () => {
    const st = s({ autoReview: "everything", permRules: { never: ["gmail"], alwaysAsk: ["send email"], allow: ["example.com"] } });
    expect(permissionDecision(st, { kind: "integration", app: "gmail", summary: "send email", alwaysKeyEligible: true }).decision).toBe("deny");
    expect(permissionDecision(st, { kind: "http", host: "example.com", summary: "send email via example.com", alwaysKeyEligible: true }).decision).toBe("ask");
    expect(permissionDecision(st, { kind: "http", host: "example.com", summary: "POST", alwaysKeyEligible: true }).decision).toBe("allow");
    expect(permissionDecision(st, { kind: "phone", host: "ceyo-control", summary: "call", alwaysKeyEligible: false }).decision).toBe("default");
    expect(permissionDecision(s({ autoReview: "everything" }), { kind: "browser", host: "x.com", alwaysKeyEligible: true }).decision).toBe("allow");
  });
  it("rule matching is phrase/token based, not substring-of-word", () => {
    expect(matchRule(["send email"], "integration gmail GMAIL_SEND_EMAIL send email")).toBe("send email");
    expect(matchRule(["delete files"], "browser example.com delete")).toBeNull();
  });
  it("usage thresholds + autotopup honesty", () => {
    expect(usageAlertThreshold(79)).toBeNull(); expect(usageAlertThreshold(80)).toBe(80); expect(usageAlertThreshold(99)).toBe(95);
    expect(autoTopupDecision(s({ autoTopup: true, autoTopupAmt: "$10", autoTopupBelow: 5 }), null).wouldTopUp).toBe(false);
    expect(autoTopupDecision(s({ autoTopup: true, autoTopupAmt: "$10", autoTopupBelow: 5 }), 3).wouldTopUp).toBe(true);
  });
});
