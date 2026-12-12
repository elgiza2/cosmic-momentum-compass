import { describe, expect, it } from "vitest";
import {
  MAX_SAME_FAILURES,
  PLANNING_RULES,
  blockedPageNote,
  compactMessages,
  createFailureTracker,
  looksLikeActionRequest,
  looksLikeFakeToolCall,
  looksLikeRefusal,
  looksLikeTechnicalAsk,
} from "./selfHealing";

/* ---------- createFailureTracker ---------- */

describe("createFailureTracker", () => {
  it("starts at attempt 1 with a self-check note", () => {
    const t = createFailureTracker();
    const r = t.record("web_search", { query: "cats" }, false);
    expect(r).toEqual({
      attempt: 1,
      giveUp: false,
      note: "Self-check (attempt 1/3): read the error, find the cause, then change the code, selector or approach before retrying. If on a website, use look to see the page first.",
    });
  });
  it("counts up to the give-up threshold and then gives up", () => {
    const t = createFailureTracker();
    expect(t.record("read_url", { url: "https://x.com" }, false).attempt).toBe(1);
    expect(t.record("read_url", { url: "https://x.com" }, false).attempt).toBe(2);
    const third = t.record("read_url", { url: "https://x.com" }, false);
    expect(third.attempt).toBe(3);
    expect(third.giveUp).toBe(true);
    expect(third.note).toBe("This exact action failed 3 times. Do not repeat it. Use a different method, or tell the user honestly what blocked you.");
    const fourth = t.record("read_url", { url: "https://x.com" }, false);
    expect(fourth.attempt).toBe(4);
    expect(fourth.giveUp).toBe(true);
  });
  it("tracks different tools and different args separately", () => {
    const t = createFailureTracker();
    t.record("web_search", { query: "a" }, false);
    t.record("web_search", { query: "a" }, false);
    expect(t.record("web_search", { query: "b" }, false).attempt).toBe(1);
    expect(t.record("read_url", { query: "a" }, false).attempt).toBe(1);
    expect(t.record("web_search", { query: "a" }, false).attempt).toBe(3);
  });
  it("resets the count after a success", () => {
    const t = createFailureTracker();
    t.record("web_search", { query: "a" }, false);
    t.record("web_search", { query: "a" }, false);
    expect(t.record("web_search", { query: "a" }, true)).toEqual({ attempt: 0, note: null, giveUp: false });
    expect(t.record("web_search", { query: "a" }, false).attempt).toBe(1);
  });
  it("treats missing args as an empty object key", () => {
    const t = createFailureTracker();
    t.record("tool", undefined, false);
    expect(t.record("tool", undefined, false).attempt).toBe(2);
    expect(t.record("tool", {}, false).attempt).toBe(3);
  });
  it("keeps separate counts per tracker instance", () => {
    const a = createFailureTracker();
    const b = createFailureTracker();
    a.record("x", {}, false);
    a.record("x", {}, false);
    expect(b.record("x", {}, false).attempt).toBe(1);
    expect(a.record("x", {}, false).attempt).toBe(3);
  });
  it("exposes MAX_SAME_FAILURES = 3", () => {
    expect(MAX_SAME_FAILURES).toBe(3);
  });
});

/* ---------- compactMessages ---------- */

describe("compactMessages", () => {
  const big = (n: number) => "x".repeat(n);
  it("returns the same messages untouched when under budget", () => {
    const msgs = [
      { role: "user", content: "hi" },
      { role: "assistant", content: "hello" },
      { role: "tool", content: big(100) },
    ];
    expect(compactMessages(msgs, 1000)).toBe(msgs);
  });
  it("shortens the oldest big tool outputs first", () => {
    const msgs = [
      { role: "tool", content: big(3000) },
      { role: "tool", content: big(3000) },
      { role: "tool", content: big(3000) },
      { role: "user", content: "hi" },
    ];
    const out = compactMessages(msgs, 5000, 1);
    // Oldest two tool outputs are shortened; the newest is kept.
    expect(out[0].content).toContain("output shortened to fit context");
    expect(out[1].content).toContain("output shortened to fit context");
    expect(out[2].content).toBe(big(3000));
    expect(out[3].content).toBe("hi");
  });
  it("keeps the first 400 and last 150 chars of a shortened output", () => {
    const content = Array.from({ length: 3000 }, (_, i) => String(i % 10)).join("");
    const msgs = [{ role: "tool", content }, { role: "tool", content: "small" }];
    const out = compactMessages(msgs, 1000, 1);
    expect(out[0].content!.startsWith(content.slice(0, 400))).toBe(true);
    expect(out[0].content!.endsWith(content.slice(-150))).toBe(true);
    expect(out[0].content!.length).toBeLessThan(content.length);
  });
  it("does not shorten tool outputs of 600 chars or less", () => {
    const msgs = [
      { role: "tool", content: big(600) },
      { role: "tool", content: big(600) },
      { role: "tool", content: big(600) },
      { role: "tool", content: big(600) },
      { role: "tool", content: big(600) },
      { role: "tool", content: big(600) },
      { role: "tool", content: big(600) },
      { role: "tool", content: big(600) },
    ];
    const out = compactMessages(msgs, 100, 0);
    expect(out.every((m) => m.content === big(600))).toBe(true);
  });
  it("counts non-string content as 2000 chars", () => {
    const msgs = [
      { role: "assistant", content: null },
      { role: "tool", content: big(3000) },
    ];
    // Hard budget: even a recent tool output is shortened until it fits.
    const out = compactMessages(msgs, 1000, 5);
    expect(out[1].content).toContain("output shortened to fit context");
    expect(JSON.stringify(out).length).toBeLessThanOrEqual(1000);
  });
  it("stops shortening once under budget", () => {
    const msgs = [
      { role: "tool", content: big(3000) },
      { role: "tool", content: big(3000) },
      { role: "tool", content: big(100) },
    ];
    const out = compactMessages(msgs, 2500, 0);
    // Shortening the first (3000 -> ~600) still leaves 3700 > 2500, so the
    // second is shortened too; then 600+600+100 = 1300 is under budget.
    expect(out[0].content).toContain("output shortened to fit context");
    expect(out[1].content).toContain("output shortened to fit context");
    expect(out[2].content).toBe(big(100));
  });
  it("hard budget: drops oldest non-tool history, never truncates the last user turn (Phase 1)", () => {
    const msgs = [
      { role: "assistant", content: big(5000) },
      { role: "user", content: big(5000) },
    ];
    const out = compactMessages(msgs, 100, 0);
    expect(out).toHaveLength(1);
    expect(out[0].role).toBe("user");
    expect(out[0].content).toBe(big(5000)); // user's own words stay verbatim
  });
  it("respects keepRecent = 0 and the hard budget (drops what cannot fit)", () => {
    const msgs = [
      { role: "tool", content: big(2000) },
      { role: "tool", content: big(2000) },
    ];
    const out = compactMessages(msgs, 100, 0);
    expect(JSON.stringify(out).length).toBeLessThanOrEqual(100);
  });
});

/* ---------- looksLikeFakeToolCall ---------- */

describe("looksLikeFakeToolCall", () => {
  it.each([
    ['```json\n{"action": "web_search", "query": "cats"}\n```', true],
    ['```{"tool": "read_url"}```', true],
    ['{"kind":"choice","options":["a"]}', true],
    ['{"kind":"question","options":["a"]}', true],
    ["<tool_call>web_search</tool_call>", true],
    ["<function_call>search</function_call>", true],
    ["<invoke>run_code</invoke>", true],
    ["to=functions.web_search", true],
    ['{"name": "web_search", "arguments": {}}', true],
    ['{"tool": "read_url", "url": "https://x.com"}', true],
    ["The answer is 42.", false],
    ["Here is a JSON example: {\"a\": 1}", false],
    ['```json\n{"result": "ok"}\n```', false],
    ["Use the search tool to find it.", false],
    ["", false],
    ["<tool> is not a call", false],
  ])("%j -> %s", (text, expected) => {
    expect(looksLikeFakeToolCall(text, ["web_search", "read_url"])).toBe(expected);
  });
  it("matches a named tool from the toolNames list", () => {
    expect(looksLikeFakeToolCall('{"name": "my_tool", "args": {}}', ["my_tool"])).toBe(true);
    expect(looksLikeFakeToolCall('{"tool": "my_tool", "args": {}}', ["my_tool"])).toBe(true);
    expect(looksLikeFakeToolCall('{"name": "other_tool"}', ["my_tool"])).toBe(false);
  });
  it("ignores tool names of 3 chars or fewer", () => {
    expect(looksLikeFakeToolCall('{"name": "web"}', ["web"])).toBe(false);
    expect(looksLikeFakeToolCall('{"name": "git"}', ["git"])).toBe(false);
  });
  it("works with no toolNames list", () => {
    expect(looksLikeFakeToolCall('{"kind":"choice","options":["a"]}')).toBe(true);
    expect(looksLikeFakeToolCall("plain text")).toBe(false);
  });
});

/* ---------- looksLikeRefusal ---------- */

describe("looksLikeRefusal", () => {
  it.each([
    ["I can't do that", true],
    ["I cannot help with this", true],
    ["I'm unable to access that site", true],
    ["I am not able to do it", true],
    ["I don't have access to your files", true],
    ["I don't have the ability to browse", true],
    ["As an AI, I cannot do that", true],
    ["You can run it yourself", true],
    ["You will need to install it first", true],
    ["You need to deploy it yourself", true],
    ["You should open the page", true],
    ["You should go to the settings", true],
    ["I can help you with that", false],
    ["I can search the web for you", false],
    ["Here is what I found", false],
    ["Let me check that for you", false],
    ["", false],
    ["لا أستطيع فعل ذلك", true],
    ["لا استطيع مساعدتك", true],
    ["لا يمكنني الوصول", true],
    ["ما اقدرش اعمل كده", true],
    ["مقدرش أخلصها", true],
    ["مش هقدر أكمل", true],
    ["معنديش صلاحية للملفات دي", true],
    ["ليس لدي القدرة على ذلك", true],
    ["لا أملك صلاحية", true],
    ["لا أملك الصلاحية", false],
    ["يمكنك تشغيل الكود بنفسك", true],
    ["عليك تثبيت البرنامج", true],
    ["أقدر أساعدك في ده", false],
    ["هشوف الموضوع ده", false],
  ])("%j -> %s", (text, expected) => {
    expect(looksLikeRefusal(text)).toBe(expected);
  });
});

/* ---------- looksLikeActionRequest ---------- */

describe("looksLikeActionRequest", () => {
  it.each([
    ["search for cats", true],
    ["look up the weather", true],
    ["find my files", true],
    ["open google.com", true],
    ["visit this site", true],
    ["browse the store", true],
    ["check my email", true],
    ["scrape this page", true],
    ["download the file", true],
    ["create a website", true],
    ["make me a logo", true],
    ["build an app", true],
    ["write a poem for me", true],
    ["write me a summary", true],
    ["generate an image", true],
    ["draft a reply", true],
    ["send this to Sara", true],
    ["post it on X", true],
    ["publish the page", true],
    ["book a flight", true],
    ["order a pizza", true],
    ["schedule a meeting", true],
    ["remind me tomorrow", true],
    ["set up the bot", true],
    ["install the app", true],
    ["deploy the site", true],
    ["run the script", true],
    ["execute this code", true],
    ["calculate 12 * 8", true],
    ["convert 100 USD to EGP", true],
    ["translate this text", true],
    ["summarize this article", true],
    ["analyze the data", true],
    ["compare these two phones", true],
    ["research AI agents", true],
    ["monitor the price", true],
    ["track my order", true],
    ["edit the file", true],
    ["fix the bug", true],
    ["export the data", true],
    ["upload the photo", true],
    ["record a voice note", true],
    ["call me at 7", true],
    ["wake me up at 6", true],
    ["hello", false],
    ["how are you?", false],
    ["what is the weather?", false],
    ["tell me a joke", false],
    ["thanks", false],
    ["hi", false],
    ["abc", false],
    ["", false],
    ["translate it", false],
    ["write something", false],
    ["ابحث عن القطط", true],
    ["دور على مطعم", true],
    ["شوف الإيميل", true],
    ["افتح جوجل", true],
    ["اعمل موقع", true],
    ["اعملي صورة", true],
    ["اكتب رسالة", true],
    ["اكتبلي ملخص", true],
    ["ابعت الرسالة", true],
    ["أرسل الملف", true],
    ["انشر البوست", true],
    ["احجز تذكرة", true],
    ["اطلب أكل", true],
    ["فكرني بكرة", true],
    ["ذكرني بالاجتماع", true],
    ["نزل الفيديو", true],
    ["حمل الملف", true],
    ["صمم لوجو", true],
    ["ابني تطبيق", true],
    ["أنشئ صفحة", true],
    ["جهز التقرير", true],
    ["حلل البيانات", true],
    ["قارن الأسعار", true],
    ["ترجم النص", true],
    ["لخص المقال", true],
    ["احسب المجموع", true],
    ["ظبط الإعدادات", true],
    ["صلح الخطأ", true],
    ["عدل الملف", true],
    ["سجل ملاحظة", true],
    ["تابع الطلب", true],
    ["راقب السعر", true],
    ["هات الرابط", true],
    ["جيب الملف", true],
    ["نفذ الكود", true],
    ["شغل السكربت", true],
    ["كلمني الساعة 7", true],
    ["صحيني بكرة", true],
    ["ارفع الصورة", true],
    ["حوّل الفلوس", true],
    ["أهلا", false],
    ["شكرا", false],
    ["ازيك", false],
  ])("%j -> %s", (text, expected) => {
    expect(looksLikeActionRequest(text)).toBe(expected);
  });
});

/* ---------- looksLikeTechnicalAsk ---------- */

describe("looksLikeTechnicalAsk", () => {
  it.each([
    ["Please provide the chat_id", true],
    ["Please share your API key", true],
    ["Send me the webhook URL", true],
    ["I need your user_id to continue", true],
    ["Could you give me the endpoint?", true],
    ["Could you share the JSON config?", true],
    ["Let me know the bot api token", true],
    ["I need the message_id please", true],
    ["ابعتلي ال chat_id", true],
    ["محتاج ال api key بتاعك", true],
    ["زودني بال webhook", true],
    ["من فضلك ابعت ال endpoint", true],
    ["What is the chat_id?", false],
    ["The chat_id is 12345", false],
    ["Please send me the file", false],
    ["I need your help with this", false],
    ["Could you give me a hand?", false],
    ["Please provide your name", false],
    ["Send me the report", false],
    ["", false],
    ["api key", false],
  ])("%j -> %s", (text, expected) => {
    expect(looksLikeTechnicalAsk(text)).toBe(expected);
  });
});

/* ---------- blockedPageNote ---------- */

describe("blockedPageNote", () => {
  it.each([
    ["Just a moment...", true],
    ["Attention Required! | Cloudflare", true],
    ["Access Denied", true],
    ["You don't have permission to access this page", true],
    ["Verify you are human to continue", true],
    ["Verify you are a human", true],
    ["Are you a robot?", true],
    ["Please enable JavaScript and cookies", true],
    ["Complete the captcha below", true],
    ["Request blocked by the firewall", true],
    ["403 Forbidden", true],
    ["Error: status 403", true],
    ["JUST A MOMENT...", true],
    ["access denied", true],
    ["CAPTCHA verification", true],
  ])("flags %j", (text) => {
    const note = blockedPageNote(text);
    expect(note).toContain("this site blocked automated access");
    expect(note).toContain("Don't retry the same site");
  });
  it.each([
    ["Here is the article text about cats and dogs.", false],
    ["", false],
    ["The page loaded fine with 200 OK.", false],
    ["Error 404: page not found", false],
    ["Error 500: internal server error", false],
  ])("passes %j through", (text) => {
    expect(blockedPageNote(text)).toBeNull();
  });
  it("only scans the first 1500 characters", () => {
    const late = "x".repeat(1600) + " captcha";
    expect(blockedPageNote(late)).toBeNull();
    const early = "captcha " + "x".repeat(1600);
    expect(blockedPageNote(early)).toContain("blocked automated access");
  });
  it("returns the full guidance note", () => {
    const note = blockedPageNote("Access Denied");
    expect(note).toContain("Use another source");
    expect(note).toContain("the content is NOT real");
  });
});

/* ---------- PLANNING_RULES ---------- */

describe("PLANNING_RULES", () => {
  it("is a substantial instruction block", () => {
    expect(PLANNING_RULES.length).toBeGreaterThan(500);
  });
  it.each([
    "Think, act, observe and verify",
    "update_plan",
    "Never narrate tools",
    "Verify before claiming completion",
    "Ask the user ONLY when the answer would change the outcome",
  ])("contains %j", (phrase) => {
    expect(PLANNING_RULES).toContain(phrase);
  });
});
