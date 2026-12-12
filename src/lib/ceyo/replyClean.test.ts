import { describe, expect, it } from "vitest";
import { cleanReplyText, extractAskUser, hasReplyLeak } from "./replyClean";

describe("extractAskUser", () => {
  it("parses [ask_user(question=..., options=[...])]", () => {
    const { text, asks } = extractAskUser('تمام، اختار:\n[ask_user(question="تحب أنهي لون؟", options=["أحمر", "أزرق"])]');
    expect(text).toBe("تمام، اختار:");
    expect(asks).toEqual([{ question: "تحب أنهي لون؟", options: ["أحمر", "أزرق"], allowFreeText: true }]);
  });

  it("parses bare ask_user with JSON and positional forms", () => {
    expect(extractAskUser('ask_user({"question":"Which one?","options":["A","B"],"allow_free_text":false})').asks)
      .toEqual([{ question: "Which one?", options: ["A", "B"], allowFreeText: false }]);
    expect(extractAskUser('[ask_user("نكمل؟", ["أيوه", "لأ"])]').asks[0].options).toEqual(["أيوه", "لأ"]);
  });

  it("parses the pipe form and raw choice JSON", () => {
    expect(extractAskUser("[ask_user: تحب إيه؟ | قهوة | شاي]").asks[0])
      .toMatchObject({ question: "تحب إيه؟", options: ["قهوة", "شاي"] });
    const raw = extractAskUser('اختار {"kind":"choice","question":"Size?","options":[{"label":"S"},{"label":"M"}]}');
    expect(raw.text).toBe("اختار");
    expect(raw.asks[0].options).toEqual(["S", "M"]);
  });

  it("leaves fenced code samples alone but converts a fenced choice card", () => {
    const code = "```js\nask_user({question: 'x'})\n```";
    expect(extractAskUser(code)).toEqual({ text: code, asks: [] });
    const card = extractAskUser('```json\n{"kind":"choice","question":"Q?","options":["A","B"]}\n```');
    expect(card.text).toBe("");
    expect(card.asks).toHaveLength(1);
  });

  it("keeps a question-only ask so it can render as a plain question", () => {
    expect(extractAskUser('[ask_user(question="اسمك إيه؟")]').asks[0])
      .toEqual({ question: "اسمك إيه؟", options: [], allowFreeText: true });
  });
});

describe("cleanReplyText", () => {
  it("strips theatrical lines and step narration, keeps the answer", () => {
    const dirty = "*يبتسم*\nأهلًا بيك!\nالخطوة الأولى: هدور على النت\nلقيت لك 3 اختيارات حلوة.\n(بابتسامة)";
    expect(cleanReplyText(dirty)).toBe("أهلًا بيك!\nلقيت لك 3 اختيارات حلوة.");
  });

  it("removes speaker tags, internal markers and as-an-AI filler", () => {
    expect(cleanReplyText("[[speaker: Sam]]\nكذكاء اصطناعي، مقدرش أعمل كده بنفسي."))
      .toBe("مقدرش أعمل كده بنفسي.");
    expect(cleanReplyText("As an AI, I cannot do that.")).toBe("I cannot do that.");
  });

  it("preserves code, inline code and math verbatim", () => {
    const text = "جرّب ده:\n```py\nx = ask_user('q')  # *يبتسم*\n```\nوالمعادلة $x^2 + y^2 = z^2$ و`code *here*` زي ما هي.";
    expect(cleanReplyText(text)).toBe(text);
  });

  it("keeps markdown bold and real emphasis", () => {
    expect(cleanReplyText("ده **مهم جدًا** فعلًا")).toBe("ده **مهم جدًا** فعلًا");
  });

  it("a plain hi stays a single clean reply with no markup", () => {
    expect(cleanReplyText("أهلًا! عامل إيه؟")).toBe("أهلًا! عامل إيه؟");
    expect(hasReplyLeak("أهلًا! عامل إيه؟")).toBe(false);
    expect(hasReplyLeak('[ask_user(question="x")]')).toBe(true);
  });
});
