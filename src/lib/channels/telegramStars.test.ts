// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseStarsPayload, starsInvoice, starsOf, starsPayload } from "./telegramStars";
import { verifyInitData } from "./telegramAccount.server";

const UID = "123e4567-e89b-12d3-a456-426614174000";

describe("Stars pricing/payload", () => {
  it("prices mirror USD plans", () => {
    expect(starsOf("plus", "monthly")).toBe(1000);
    expect(starsOf("pro", "monthly")).toBe(3000);
    expect(starsOf("ultra", "monthly")).toBe(6000);
    expect(starsOf("nope", "monthly")).toBeNull();
  });
  it("payload round-trips and rejects junk", () => {
    expect(parseStarsPayload(starsPayload(UID, "pro", "monthly"))).toEqual({ tier: "pro", interval: "monthly", userId: UID });
    expect(parseStarsPayload("ceyo:pro:monthly:not-a-uuid")).toBeNull();
    expect(parseStarsPayload("hello")).toBeNull();
  });
  it("monthly invoice is XTR recurring 30d", () => {
    const inv = starsInvoice(42, UID, "plus", "monthly")!;
    expect(inv.currency).toBe("XTR");
    expect(inv.prices[0].amount).toBe(1000);
    expect(inv.subscription_period).toBe(2592000);
    expect(starsInvoice(42, UID, "plus", "yearly")!.subscription_period).toBeUndefined();
  });
});

describe("verifyInitData", () => {
  async function sign(params: Record<string, string>, token: string) {
    const enc = new TextEncoder();
    const hmac = async (key: BufferSource, data: string) => {
      const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(data)));
    };
    const check = Object.entries(params).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join("\n");
    const secret = await hmac(enc.encode("WebAppData"), token);
    const hash = Array.from(await hmac(secret, check), (b) => b.toString(16).padStart(2, "0")).join("");
    return new URLSearchParams({ ...params, hash }).toString();
  }
  it("accepts valid, rejects tampered/expired", async () => {
    const now = String(Math.floor(Date.now() / 1000));
    const good = await sign({ auth_date: now, user: JSON.stringify({ id: 7, first_name: "Hamza" }) }, "tok");
    expect((await verifyInitData(good, "tok"))?.id).toBe(7);
    expect(await verifyInitData(good.replace("Hamza", "Evil"), "tok")).toBeNull();
    expect(await verifyInitData(good, "wrong")).toBeNull();
    const old = await sign({ auth_date: "1000000000", user: JSON.stringify({ id: 7 }) }, "tok");
    expect(await verifyInitData(old, "tok")).toBeNull();
  });
});
