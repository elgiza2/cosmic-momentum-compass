import { describe, expect, it } from "vitest";
import { sanitizeInteractiveCard, nextIndex, cardActionMessage } from "./interactiveCard";
import { buildTranscript } from "@/lib/agentsky/transcript";

const hotel = { cardId: "h1", kind: "hotel", title: "Cairo", items: [
  { title: "Nile Hotel", image: "https://x.com/a.jpg", rating: 4.6, reviews: 1200, price: "$90/night", subtitle: "Zamalek", details: ["Pool", "Breakfast"] },
  { title: "Pyramids View", rating: 9, image: "http://insecure.com/b.jpg" },
], actions: [{ id: "book", label: "احجز", primary: true }, { id: "next", label: "غيره" }] };

describe("interactive cards", () => {
  it("sanitizes: https images only, rating clamped, next action dropped", () => {
    const c = sanitizeInteractiveCard(hotel)!;
    expect(c.items).toHaveLength(2);
    expect(c.items[1].image).toBeUndefined();
    expect(c.items[1].rating).toBe(5);
    expect(c.actions.map((a) => a.id)).toEqual(["book"]);
  });
  it("generic kinds + invalid rejected", () => {
    expect(sanitizeInteractiveCard({ kind: "movie", items: [{ title: "Film" }] })?.kind).toBe("movie");
    expect(sanitizeInteractiveCard({ kind: "nope", items: [{ title: "X" }] })?.kind).toBe("generic");
    expect(sanitizeInteractiveCard({ items: [] })).toBeNull();
  });
  it("cycles in place with wrap", () => {
    expect(nextIndex(0, 3, 1)).toBe(1); expect(nextIndex(2, 3, 1)).toBe(0); expect(nextIndex(0, 3, -1)).toBe(2);
  });
  it("action message is structured with cardId", () => {
    const c = sanitizeInteractiveCard(hotel)!;
    expect(cardActionMessage(c, "book", c.items[0], true)).toContain("cardId=h1");
  });
  it("bot update with same cardId replaces original card, no new card", () => {
    const ev = (id: string, title: string) => ({ id, type: "agent.tool_result", part: { type: "tool_result", call_id: id, tool_name: "show_card", status: "ok", result: JSON.stringify({ type: "ceyo.widget", widget: "interactive_card", data: { ...hotel, items: [{ title }] } }) } });
    const turns = buildTranscript([
      { id: "u1", type: "user.message", text: "hotel" }, ev("c1", "First"),
      { id: "a1", type: "agent.text", text: "here" }, { id: "i1", type: "idle" },
      { id: "u2", type: "user.message", text: "other" }, ev("c2", "Second"),
    ] as never, "en", false);
    const cards = turns.flatMap((t) => t.type === "agent" ? t.cards : []);
    expect(cards).toHaveLength(1);
    expect((cards[0] as any).data.items[0].title).toBe("Second");
  });
});
