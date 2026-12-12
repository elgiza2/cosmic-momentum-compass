import { describe, expect, it } from "vitest";
import { capToolResultForModel, compactMessages, createFailureTracker } from "./selfHealing";

describe("self healing", () => {
  it("gives up after 3 identical failures", () => {
    const t = createFailureTracker();
    expect(t.record("run_code", { code: "x" }, false).giveUp).toBe(false);
    expect(t.record("run_code", { code: "x" }, false).giveUp).toBe(false);
    expect(t.record("run_code", { code: "x" }, false).giveUp).toBe(true);
  });
  it("resets after success", () => {
    const t = createFailureTracker();
    t.record("a", {}, false); t.record("a", {}, false); t.record("a", {}, true);
    expect(t.record("a", {}, false).attempt).toBe(1);
  });
  it("truncates recent huge browser results when still over budget", () => {
    const msgs = [
      { role: "system", content: "sys" },
      { role: "user", content: "open the site" },
      ...Array.from({ length: 5 }, (_, i) => ({ role: "tool", tool_call_id: String(i), content: "d".repeat(30_000) })),
    ];
    compactMessages(msgs as never, 40_000, 5);
    const total = msgs.reduce((n, m) => n + (m.content?.length ?? 0), 0);
    expect(total).toBeLessThanOrEqual(45_000);
    expect(msgs[1].content).toBe("open the site");
  });
  it("caps a single tool result for the model", () => {
    const capped = capToolResultForModel("x".repeat(50_000));
    expect(capped.length).toBeLessThan(13_000);
    expect(capped).toContain("truncated");
    expect(capToolResultForModel("short")).toBe("short");
  });
  it("shortens old tool outputs but keeps recent ones", () => {
    const msgs = Array.from({ length: 10 }, (_, i) => ({ role: "tool", tool_call_id: String(i), content: "x".repeat(10_000) }));
    compactMessages(msgs, 70_000, 6);
    expect(msgs[0].content!.length).toBeLessThan(1000);
    expect(msgs[9].content!.length).toBe(10_000);
  });
});
import { looksLikeFakeToolCall, looksLikeRefusal } from "./selfHealing";
describe("doer guards", () => {
  it("detects tool calls written as text", () => {
    expect(looksLikeFakeToolCall('```json\n{"action": "navigate", "url": "https://web.telegram.org"}\n```')).toBe(true);
    expect(looksLikeFakeToolCall('<tool_call>{"x":1}</tool_call>')).toBe(true);
    expect(looksLikeFakeToolCall('{"name": "telegram_bot", "arguments": {}}', ["telegram_bot"])).toBe(true);
    expect(looksLikeFakeToolCall("Your bot is live at https://t.me/example_bot")).toBe(false);
  });
  it("detects refusals and manual instructions", () => {
    expect(looksLikeRefusal("I can't access Telegram from here.")).toBe(true);
    expect(looksLikeRefusal("للأسف لا أستطيع تشغيل البوت")).toBe(true);
    expect(looksLikeRefusal("You need to deploy this Flask app on Heroku.")).toBe(true);
    expect(looksLikeRefusal("Done — your bot replies to /start now.")).toBe(false);
  });
});

import { looksLikeTechnicalAsk } from "./selfHealing";
describe("looksLikeTechnicalAsk", () => {
  it("catches asking an everyday user for chat_id or API steps", () => {
    expect(looksLikeTechnicalAsk("برجاء مشاركة الـ `chat_id` أو توضيح مكان وجود الرسائل")).toBe(true);
    expect(looksLikeTechnicalAsk("Please provide the chat_id of the group so I can call getUpdates.")).toBe(true);
  });
  it("leaves normal answers and plain questions alone", () => {
    expect(looksLikeTechnicalAsk("Here are your 5 newest messages.")).toBe(false);
    expect(looksLikeTechnicalAsk("محتاج أعرف تحب الرد يكون رسمي ولا ودّي؟")).toBe(false);
  });
});

import { blockedPageNote } from "./selfHealing";
describe("blockedPageNote", () => {
  it("flags anti-bot pages that came back as successful reads", () => {
    expect(blockedPageNote("Just a moment... Enable JavaScript and cookies to continue")).not.toBeNull();
    expect(blockedPageNote('{"text":"Access Denied\\nYou don\'t have permission to access"}')).not.toBeNull();
  });
  it("ignores normal pages", () => {
    expect(blockedPageNote("iPhone 16 Pro 128GB — 54,999 EGP. Free delivery.")).toBeNull();
  });
});

describe("huge stored history regression (Dec 12 poisoned conversation)", () => {
  it("history fits its budget, system has its own ceiling, data URLs stripped (Phase 1 contract)", async () => {
    const { messagesSize, dropOrphanTools } = await import("./selfHealing");
    const msgs: any[] = [
      { role: "system", content: "s".repeat(60_000) },
      { role: "system", content: "" },
      ...Array.from({ length: 15 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "x".repeat(20_000) })),
      { role: "assistant", content: "", tool_calls: [{ id: "1", type: "function", function: { name: "browser", arguments: "a".repeat(80_000) } }] },
      { role: "tool", tool_call_id: "1", content: "t".repeat(30_000) },
      { role: "tool", tool_call_id: "orphan", content: "o".repeat(5_000) },
      { role: "user", content: [{ type: "text", text: "كمل" }, { type: "image_url", image_url: { url: "data:image/png;base64," + "B".repeat(500_000) } }] },
    ];
    compactMessages(msgs, 40_000, 5);
    const historySize = msgs.filter((m: any) => m.role !== "system").reduce((n: number, m: any) => n + JSON.stringify(m).length, 0);
    const systemSize = msgs.filter((m: any) => m.role === "system").reduce((n: number, m: any) => n + JSON.stringify(m).length, 0);
    expect(historySize).toBeLessThanOrEqual(40_000);
    expect(systemSize).toBeLessThanOrEqual(48_100);
    expect(JSON.stringify(msgs)).not.toContain("base64,BBBB");
    expect(JSON.stringify(msgs)).not.toContain("orphan");
    expect(JSON.stringify(msgs)).toContain("كمل");
    dropOrphanTools(msgs);
  });
});

import {
  BIG_TASK_PLAN_DIRECTIVE,
  PLANNING_RULES,
  STEER_PLAN_NOTE,
  alternativeRouteDirective,
  askGateRejection,
  looksLikeGiveUp,
  toolRoute,
} from "./selfHealing";

describe("ask gate (item 1: ask only when the answer changes the outcome)", () => {
  it("rejects a technical ask once, then allows the handoff", () => {
    const q = "Please provide the chat_id so I can call getUpdates.";
    expect(askGateRejection(q, 0, false)).toContain("find yourself");
    expect(askGateRejection(q, 0, true)).toBeNull();
  });
  it("rejects a second ask in the same run once", () => {
    expect(askGateRejection("Which colour do you prefer?", 1, false)).toContain("already asked once");
    expect(askGateRejection("Which colour do you prefer?", 1, true)).toBeNull();
  });
  it("allows a first outcome-changing ask", () => {
    expect(askGateRejection("Send the 500 EGP to Ahmed or to Sara?", 0, false)).toBeNull();
  });
  it("planning rules carry the outcome test, defaults and batching", () => {
    expect(PLANNING_RULES).toContain("ONLY when the answer would change the outcome");
    expect(PLANNING_RULES).toContain("sensible default");
    expect(PLANNING_RULES).toContain("batch every open question into ONE ask_user");
    expect(PLANNING_RULES).toContain("at least 2 distinct routes");
  });
});

describe("alternatives on failure (item 6)", () => {
  it("maps each failing route to a different route", () => {
    expect(alternativeRouteDirective("browser")).toContain("read_url");
    expect(alternativeRouteDirective("read_url")).toContain("browser");
    expect(alternativeRouteDirective("request_integration_action")).toContain("connect_app");
    expect(alternativeRouteDirective("run_code")).toContain("different approach");
    expect(alternativeRouteDirective("apify_run")).toContain("different Actor");
  });
  it("counts distinct routes, not distinct tool names", () => {
    expect(toolRoute("browser")).not.toBe(toolRoute("read_url"));
    expect(toolRoute("web_search")).toBe(toolRoute("news_search"));
    expect(toolRoute("apify_search")).toBe(toolRoute("apify_run"));
  });
  it("detects give-up / hand-back finals in English and Arabic", () => {
    expect(looksLikeGiveUp("I couldn't complete that, please try again later.")).toBe(true);
    expect(looksLikeGiveUp("مقدرتش أكمل المهمة دي")).toBe(true);
    expect(looksLikeGiveUp("Done — the price is 54,999 EGP.")).toBe(false);
  });
  it("peek reports giveUp without mutating the tracker", () => {
    const t = createFailureTracker();
    t.record("browser", { url: "x" }, false);
    t.record("browser", { url: "x" }, false);
    expect(t.peek("browser", { url: "x" })).toEqual({ attempt: 2, giveUp: false });
    t.record("browser", { url: "x" }, false);
    expect(t.peek("browser", { url: "x" }).giveUp).toBe(true);
    expect(t.peek("browser", { url: "y" }).giveUp).toBe(false);
  });
});

describe("steering + big-task plan (item 2)", () => {
  it("directives require a short update_plan", () => {
    expect(BIG_TASK_PLAN_DIRECTIVE).toContain("update_plan");
    expect(BIG_TASK_PLAN_DIRECTIVE).toContain("3-5");
    expect(STEER_PLAN_NOTE).toContain("update_plan now");
    expect(STEER_PLAN_NOTE).toContain("steer this same task");
  });
});
