import { describe, expect, it } from "vitest";
import { detectCardIntent, cardDirective, looksLikeStaticCardAnswer, cardFromMarkdownTable, cardFromQuizText } from "./cardIntent";

describe("detectCardIntent", () => {
  it("hotels + comparison + quiz (the live failure)", () => {
    expect(detectCardIntent("ابحث عن 3 فنادق في القاهرة وقارنهم في كارت تفاعلي")?.kind).toBe("hotel");
    expect(detectCardIntent("وبعدين اعمل اختبار 3 أسئلة")?.kind).toBe("quiz");
    expect(detectCardIntent("compare iPhone vs Samsung")?.kind).toBe("comparison");
    expect(detectCardIntent("quiz me on history")).toEqual({ kind: "quiz", needsSearch: false });
  });
  it("ignores ordinary chat and card events", () => {
    expect(detectCardIntent("ازيك عامل ايه")).toBeNull();
    expect(detectCardIntent("[كارت hotel] المستخدم ضغط \"book\"")).toBeNull();
  });
  it("directive forbids tables/text quiz", () => {
    expect(cardDirective({ kind: "hotel", needsSearch: true })).toMatch(/NEVER present options as a markdown table/);
    expect(cardDirective({ kind: "quiz", needsSearch: false })).toMatch(/NEVER write questions/);
  });
});

describe("static answer rejection + rescue", () => {
  const table = "| الفندق | السعر | التقييم |\n|---|---|---|\n| **Nile Ritz** | $200 | 4.8 |\n| Marriott | $150 | 4.6 |\n| Kempinski | $180 | 4.7 |";
  it("detects table/list/text-quiz finals", () => {
    expect(looksLikeStaticCardAnswer(table, { kind: "hotel", needsSearch: true })).toBe(true);
    expect(looksLikeStaticCardAnswer("1. أ\n2. ب\n3. ج", { kind: "comparison", needsSearch: true })).toBe(true);
    expect(looksLikeStaticCardAnswer("سؤال؟\nأ) واحد\nب) اتنين\nج) تلاتة", { kind: "quiz", needsSearch: false })).toBe(true);
    expect(looksLikeStaticCardAnswer("تمام، دي أفضل الخيارات:", { kind: "hotel", needsSearch: true })).toBe(false);
  });
  it("converts table to card items with price/rating/details", () => {
    const card = cardFromMarkdownTable(table, "hotel");
    expect(card?.kind).toBe("hotel");
    expect(card?.items).toHaveLength(3);
    expect(card?.items[0]).toMatchObject({ title: "Nile Ritz", price: "$200", rating: 4.8 });
    expect(card?.items[0].details?.join(" ")).toContain("السعر");
  });
  it("converts text quiz to quiz card", () => {
    const card = cardFromQuizText("ما عاصمة مصر؟\nأ) القاهرة\nب) الجيزة\nج) الإسكندرية\n\nكم عدد أيام الأسبوع؟\nأ) 5\nب) 7\nج) 9");
    expect(card?.kind).toBe("quiz");
    expect(card?.questions).toHaveLength(2);
    expect(card?.questions?.[0].choices).toEqual(["القاهرة", "الجيزة", "الإسكندرية"]);
  });
});
