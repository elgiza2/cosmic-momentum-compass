import { BOT_SKILLS } from "./botSkills";

/** Consumers for the preview-shell settings blob.
 * The shell (PreviewShellPage.tsx) persists these in
 * user_settings.notifications.preview; before this module NOTHING on the
 * server read them, so every toggle below was cosmetic. This file is the
 * pure decision layer; previewSettings.server.ts loads the blob.
 * Defaults mirror the shell's applyData defaults exactly. */
export type PreviewSettings = {
  autoReview: "on" | "everything";
  permRules: { alwaysAsk: string[]; allow: string[]; never: string[] };
  autoTopup: boolean; autoTopupAmt: string; autoTopupBelow: number;
  dataSharing: boolean; usageAlerts: boolean; notif: boolean;
  coreSkills: Record<string, Record<string, boolean>>;
  prefs: Record<string, unknown>;
};
export const DEFAULT_PREVIEW_SETTINGS: PreviewSettings = {
  autoReview: "on", permRules: { alwaysAsk: [], allow: [], never: [] },
  autoTopup: false, autoTopupAmt: "$10", autoTopupBelow: 5,
  dataSharing: true, usageAlerts: true, notif: false, coreSkills: {}, prefs: {},
};
const strs = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim().slice(0, 200)).slice(0, 100) : [];
export function parsePreviewSettings(notifications: unknown): PreviewSettings {
  const all = notifications && typeof notifications === "object" ? (notifications as Record<string, unknown>) : {};
  const p = (all.preview && typeof all.preview === "object" ? all.preview : {}) as Record<string, unknown>;
  const rules = (p.permRules && typeof p.permRules === "object" ? p.permRules : {}) as Record<string, unknown>;
  const core: PreviewSettings["coreSkills"] = {};
  if (p.coreSkills && typeof p.coreSkills === "object") {
    for (const [botId, v] of Object.entries(p.coreSkills as Record<string, unknown>)) {
      if (!v || typeof v !== "object") continue;
      core[botId] = {};
      for (const [k, on] of Object.entries(v as Record<string, unknown>)) if (typeof on === "boolean") core[botId][k] = on;
    }
  }
  return {
    autoReview: p.autoReview === "everything" ? "everything" : "on",
    permRules: { alwaysAsk: strs(rules.alwaysAsk), allow: strs(rules.allow), never: strs(rules.never) },
    autoTopup: p.autoTopup === true,
    autoTopupAmt: typeof p.autoTopupAmt === "string" ? p.autoTopupAmt : "$10",
    autoTopupBelow: typeof p.autoTopupBelow === "number" && Number.isFinite(p.autoTopupBelow) ? p.autoTopupBelow : 5,
    dataSharing: p.dataSharing !== false,
    usageAlerts: p.usageAlerts !== false,
    notif: p.notif === true,
    coreSkills: core,
    prefs: p.prefs && typeof p.prefs === "object" ? (p.prefs as Record<string, unknown>) : {},
  };
}

/** Preview CORE_SKILLS keys are DISPLAY NAMES (ceyo-full-preview.html:
 * flipToggle(this,'skill:${b.id}:${k[0]}')), only 9 of the 24 BOT_SKILLS
 * groups are toggleable there. Map name -> BOT_SKILLS id; unknown names
 * are ignored, never guessed. */
export const CORE_SKILL_ID_BY_NAME: Record<string, string> = {
  "Web search & reading": "web", "Browser": "browser",
  "Cloud computer & code": "computer", "Documents & PDFs": "documents",
  "Video & media": "video", "Routines": "routines", "Memory": "memory",
  "Connected apps": "apps", "Calls": "calls",
};
/** Tools to remove for this bot because the owner switched a core skill
 * OFF (explicit false only; absent = on, matching preview + bots.look). */
export function coreSkillsDisabledTools(s: PreviewSettings, botId?: string | null): Set<string> {
  const off = new Set<string>();
  if (!botId) return off;
  for (const [name, on] of Object.entries(s.coreSkills[botId] || {})) {
    if (on !== false) continue;
    const id = CORE_SKILL_ID_BY_NAME[name];
    const group = BOT_SKILLS.find((g) => g.id === id);
    if (group) for (const t of group.tools) off.add(t);
  }
  return off;
}
export function coreSkillsOffNames(s: PreviewSettings, botId?: string | null): string[] {
  if (!botId) return [];
  return Object.entries(s.coreSkills[botId] || {}).filter(([n, on]) => on === false && CORE_SKILL_ID_BY_NAME[n]).map(([n]) => n);
}

/** Free-text rule matching. Rules are owner-typed phrases ("send email",
 * "gmail", "delete files"); there is no structured target to compare, so
 * match conservatively: whole phrase as substring, or every significant
 * token present in the action haystack (kind+host+app+tool+summary). */
const STOP = new Set(["the", "a", "an", "to", "for", "me", "my", "please", "always", "never", "ask", "allow", "without", "asking"]);
const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9@._/-]+/g, " ").replace(/\s+/g, " ").trim();
export function matchRule(rules: string[], haystack: string): string | null {
  const hay = ` ${norm(haystack)} `;
  for (const rule of rules) {
    const r = norm(rule);
    if (!r) continue;
    if (hay.includes(r)) return rule;
    const tokens = r.split(" ").filter((t) => t.length > 2 && !STOP.has(t));
    if (tokens.length && tokens.every((t) => hay.includes(t))) return rule;
  }
  return null;
}

export type PermissionDecision = { decision: "deny" | "ask" | "allow" | "default"; rule?: string; reason: string };
/** Precedence: never > alwaysAsk > allow-rule > Run Everything > default
 * (existing per-app / always-allow grants / approval card).
 * SAFETY BOUND: allow-rule and Run Everything may only auto-run actions
 * the existing gate already deems always-allowable (alwaysKeyEligible:
 * browser/http/webhook with a scoped key, publish:<site>, message:<user>,
 * integration writes). Spend/phone/desktop/vault/apify/code
 * (alwaysKey=null) ALWAYS keep their card — the shell toast already
 * promises "sensitive actions still ask you", and the preview copy
 * "Bots run without asking first" must not silently widen that. */
export function permissionDecision(
  s: PreviewSettings,
  action: { kind: string; host?: string; app?: string; toolSlug?: string; summary?: string; alwaysKeyEligible: boolean },
): PermissionDecision {
  const hay = [action.kind, action.host, action.app, action.toolSlug, action.summary].filter(Boolean).join(" ");
  const never = matchRule(s.permRules.never, hay);
  if (never) return { decision: "deny", rule: never, reason: `Owner rule (Never): ${never}` };
  const ask = matchRule(s.permRules.alwaysAsk, hay);
  if (ask) return { decision: "ask", rule: ask, reason: `Owner rule (Always ask): ${ask}` };
  if (action.alwaysKeyEligible) {
    const allow = matchRule(s.permRules.allow, hay);
    if (allow) return { decision: "allow", rule: allow, reason: `Owner rule (Allow without asking): ${allow}` };
    if (s.autoReview === "everything") return { decision: "allow", reason: "Run Everything is on" };
  }
  return { decision: "default", reason: "Auto-review: existing approval rules apply" };
}

/** Advisory prompt note (enforcement is permissionDecision + disabled
 * tools; the model must also not promise what the gate will block). */
export function settingsPromptNote(s: PreviewSettings, botId?: string | null): string {
  const lines: string[] = [];
  const off = coreSkillsOffNames(s, botId);
  if (off.length) lines.push(`The owner switched these core skills OFF for you: ${off.join(", ")}. Their tools are unavailable; do not claim you used them, offer the closest allowed alternative.`);
  const fmt = (label: string, rules: string[]) => rules.length ? `${label}: ${rules.slice(0, 20).map((r) => JSON.stringify(r)).join("; ")}` : "";
  const ruleLines = [fmt("Never do", s.permRules.never), fmt("Always ask first", s.permRules.alwaysAsk), fmt("Allowed without asking", s.permRules.allow)].filter(Boolean);
  if (ruleLines.length) lines.push(`Owner permission rules (data, enforced by the approval gate):\n${ruleLines.join("\n")}`);
  lines.push(s.autoReview === "everything"
    ? "Approval mode: Run Everything for ordinary actions; sensitive actions (spend, phone, desktop, vault, publish without a scoped grant) still show an approval card — stop and wait when one appears."
    : "Approval mode: Auto-review — consequential actions show an approval card; stop and wait when one appears.");
  return `\n# Owner settings\n${lines.join("\n")}`;
}

/** Usage-alert thresholds (percent of today's limit). */
export function usageAlertThreshold(pct: number): 80 | 95 | null {
  if (!Number.isFinite(pct)) return null;
  return pct >= 95 ? 95 : pct >= 80 ? 80 : null;
}
/** Auto top-up decision ONLY. There is no credit balance, saved payment
 * method or off-session charge in the codebase (plans = daily token
 * allowance), so nothing may execute this yet — see README. */
export function autoTopupDecision(s: PreviewSettings, remainingUsd: number | null): { wouldTopUp: boolean; amountUsd: number; reason: string } {
  const amountUsd = Math.max(0, parseInt(s.autoTopupAmt.replace(/[^0-9]/g, ""), 10) || 0);
  if (!s.autoTopup) return { wouldTopUp: false, amountUsd, reason: "auto top-up off" };
  if (remainingUsd === null) return { wouldTopUp: false, amountUsd, reason: "no credit balance exists to compare against autoTopupBelow" };
  return { wouldTopUp: remainingUsd < s.autoTopupBelow, amountUsd, reason: remainingUsd < s.autoTopupBelow ? "below threshold" : "above threshold" };
}
