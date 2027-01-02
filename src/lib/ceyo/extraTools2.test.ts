import { afterEach, describe, expect, it, vi } from "vitest";
import { extraTools } from "./extraTools.server";
import { executeHttpRequest } from "./actionApproval.server";

const byName = (name: string, ctx?: Parameters<typeof extraTools>[0]) =>
  extraTools(ctx).find((t) => t.name === name)!;

describe("extraTools list", () => {
  it("has 9 tools without a context", () => {
    const names = extraTools().map((t) => t.name);
    expect(names).toEqual([
      "http_request", "telegram_bot", "weather", "exchange_rate", "crypto_price",
      "wikipedia", "news_feed", "qr_code", "current_time",
    ]);
  });
  it("adds 4 hosted tools with a context", () => {
    const names = extraTools({ db: {} as never, userId: "u1" }).map((t) => t.name);
    expect(names).toContain("host_telegram_bot");
    expect(names).toContain("read_telegram_messages");
    expect(names).toContain("publish_website");
    expect(names).toContain("stop_telegram_bot");
    expect(names).toHaveLength(13);
  });
  it("every tool has a valid function spec", () => {
    for (const t of extraTools({ db: {} as never, userId: "u1" })) {
      expect((t.def as { type: string }).type).toBe("function");
      expect((t.def as { function: { name: string } }).function.name).toBe(t.name);
      expect(typeof t.run).toBe("function");
    }
  });
});

describe("http_request", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it("performs a GET and returns status, headers and body", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response('{"a":1}', { status: 200, headers: { "content-type": "application/json" } });
    }));
    const out = JSON.parse(await byName("http_request").run({ url: "https://api.example.com/data" }));
    expect(out).toEqual({ status: 200, ok: true, content_type: "application/json", body: '{"a":1}' });
    expect(seen!.init.method).toBe("GET");
    // fetchPublic normalizes headers into a Headers object and adds the UA.
    expect(new Headers(seen!.init.headers).get("user-agent")).toBe("CeyoAgent/1.0");
  });
  // Non-GET is approval-gated: without an app-chat context it must refuse
  // and never reach the network. Body serialization is tested on
  // executeHttpRequest, the exact executor an approved action runs.
  it("refuses a non-GET request without an approval context", async () => {
    const fetchMock = vi.fn(async () => new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(byName("http_request").run({ url: "https://api.example.com/x", method: "POST", body: { a: 1 } }))
      .rejects.toThrow("Approval is unavailable here");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("posts a JSON object body and adds the content type", async () => {
    let seenInit: RequestInit | undefined;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      seenInit = init;
      return new Response("ok", { status: 201 });
    }));
    const out = JSON.parse(await executeHttpRequest({ url: "https://api.example.com/x", method: "POST", body: { a: 1 } }));
    expect(out.status).toBe(201);
    expect(seenInit?.body).toBe(JSON.stringify({ a: 1 }));
    expect(new Headers(seenInit?.headers).get("content-type")).toBe("application/json");
  });
  it("passes a string body through and keeps a given content type", async () => {
    let seenInit: RequestInit | undefined;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      seenInit = init;
      return new Response("ok", { status: 200 });
    }));
    await executeHttpRequest({ url: "https://api.example.com/x", method: "PUT", headers: { "Content-Type": "text/plain" }, body: "raw" });
    expect(seenInit?.body).toBe("raw");
    expect(new Headers(seenInit?.headers).get("content-type")).toBe("text/plain");
  });
  it("ignores the body for GET", async () => {
    let seenInit: RequestInit | undefined;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      seenInit = init;
      return new Response("ok", { status: 200 });
    }));
    await byName("http_request").run({ url: "https://api.example.com/x", method: "GET", body: { a: 1 } });
    expect(seenInit?.body).toBeUndefined();
  });
  it("rejects invalid URLs and private hosts", async () => {
    await expect(byName("http_request").run({ url: "not-a-url" })).rejects.toThrow();
    await expect(byName("http_request").run({ url: "http://localhost/x" })).rejects.toThrow("Use a public website URL");
    await expect(byName("http_request").run({ url: "https://example.com", method: "FETCH" })).rejects.toThrow();
  });
  it("clips a long body", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x".repeat(20000), { status: 200 })));
    const out = JSON.parse(await byName("http_request").run({ url: "https://example.com" }));
    expect(out.body.length).toBe(15000 + "\n…[truncated]".length);
  });
});

describe("telegram_bot", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  const token = "123456:ABCdefGHIjklMNOpqrstUVWXYZ0123456789";
  const ok = (result: unknown) => new Response(JSON.stringify({ ok: true, result }), { status: 200 });

  it("validates the token and method", async () => {
    await expect(byName("telegram_bot").run({ token: "bad", method: "getMe" })).rejects.toThrow("Invalid bot token");
    await expect(byName("telegram_bot").run({ token, method: "bad method!" })).rejects.toThrow();
    await expect(byName("telegram_bot").run({ token, method: "a" })).rejects.toThrow();
  });
  it("calls the Bot API and returns the result", async () => {
    let seenUrl = "";
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      seenUrl = url;
      return ok({ id: 1, username: "mybot", first_name: "Bot" });
    }));
    const out = JSON.parse(await byName("telegram_bot").run({ token, method: "getMe" }));
    expect(seenUrl).toBe(`https://api.telegram.org/bot${token}/getMe`);
    expect(out.username).toBe("mybot");
  });
  it("returns send proof with a t.me link when the chat has a username", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok({ message_id: 42, chat: { id: 7, username: "someone", type: "private" } })));
    const out = JSON.parse(await byName("telegram_bot", { db: {} as never, userId: "u1", preApproved: true }).run({ token, method: "sendMessage", params: { chat_id: 7, text: "hi" } }));
    expect(out).toMatchObject({ sent: true, method: "sendMessage", message_id: 42, chat_id: 7, message_link: "https://t.me/someone/42" });
    expect(out.note).toContain("message id");
  });
  it("returns a null link when the chat has no username", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok({ message_id: 9, chat: { id: 7, type: "group", title: "Team" } })));
    const out = JSON.parse(await byName("telegram_bot", { db: {} as never, userId: "u1", preApproved: true }).run({ token, method: "sendMessage", params: { chat_id: 7, text: "hi" } }));
    expect(out.message_link).toBeNull();
    expect(out.chat).toBe("Team");
  });
  it("throws the Telegram description on API failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: false, description: "Forbidden: bot was blocked" }), { status: 403 })));
    await expect(byName("telegram_bot").run({ token, method: "getMe" })).rejects.toThrow("Telegram: Forbidden: bot was blocked");
  });
  it("reply_start requires reply_text", async () => {
    await expect(byName("telegram_bot").run({ token, method: "reply_start" })).rejects.toThrow("reply_text required");
  });
  it("reply_start reports an already-hosted bot without polling", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok({ url: "https://web.ceyo.si/api/public/tg-bot/doc-1" })));
    const out = JSON.parse(await byName("telegram_bot", { db: {} as never, userId: "u1", preApproved: true }).run({ token, method: "reply_start", reply_text: "Hi!" }));
    expect(out).toEqual({ hosted: true, note: "This bot is already hosted 24/7 and answers by itself; nothing to poll." });
  });
  it("reply_start answers only /start messages unless reply_all is set", async () => {
    const calls: Array<{ method: string; params: unknown }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      const method = url.split("/").pop()!;
      const params = JSON.parse(String(init.body));
      calls.push({ method, params });
      if (method === "getWebhookInfo") return ok({ url: "" });
      if (method === "getUpdates" && params.offset === undefined) {
        return ok([
          { update_id: 1, message: { chat: { id: 11 }, text: "/start" } },
          { update_id: 2, message: { chat: { id: 22 }, text: "hello" } },
          { update_id: 3, message: { chat: { id: 33 }, text: "/start again" } },
        ]);
      }
      if (method === "sendMessage") return ok({ message_id: 100 + (params as { chat_id: number }).chat_id });
      return ok({});
    }));
    const out = JSON.parse(await byName("telegram_bot", { db: {} as never, userId: "u1", preApproved: true }).run({ token, method: "reply_start", reply_text: "Welcome!" }));
    expect(out.processed).toBe(3);
    expect(out.replied).toBe(2);
    expect(out.sent).toEqual([
      { chat_id: 11, message_id: 111 },
      { chat_id: 33, message_id: 133 },
    ]);
    const offsetCall = calls.find((c) => c.method === "getUpdates" && (c.params as { offset?: number }).offset === 4);
    expect(offsetCall).toBeDefined();
  });
  it("reply_start with reply_all answers every message", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      const method = url.split("/").pop()!;
      if (method === "getWebhookInfo") return ok({ url: "" });
      if (method === "getUpdates" && !String(init.body).includes("offset")) {
        return ok([{ update_id: 5, message: { chat: { id: 1 }, text: "anything" } }]);
      }
      if (method === "sendMessage") return ok({ message_id: 1 });
      return ok({});
    }));
    const out = JSON.parse(await byName("telegram_bot", { db: {} as never, userId: "u1", preApproved: true }).run({ token, method: "reply_start", reply_text: "Hi", reply_all: true }));
    expect(out.replied).toBe(1);
  });
});

describe("weather", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it("throws when the city is not found", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ results: [] }), { status: 200 })));
    await expect(byName("weather").run({ city: "Nowhere" })).rejects.toThrow("City not found");
  });
  it("returns the place and forecast", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("geocoding-api")) return new Response(JSON.stringify({ results: [{ name: "Cairo", country: "Egypt", latitude: 30, longitude: 31 }] }), { status: 200 });
      return new Response(JSON.stringify({ current: { temperature_2m: 25 } }), { status: 200 });
    }));
    const out = JSON.parse(await byName("weather").run({ city: "Cairo" }));
    expect(out.place).toBe("Cairo, Egypt");
    expect(out.current.temperature_2m).toBe(25);
  });
});

describe("exchange_rate", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it("returns a single rate when 'to' is given", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ rates: { EGP: 48.5 }, time_last_update_utc: "Fri, 11 Dec 2026" }), { status: 200 })));
    const out = JSON.parse(await byName("exchange_rate").run({ base: "USD", to: "egp" }));
    expect(out).toEqual({ base: "USD", to: "egp", rate: 48.5, updated: "Fri, 11 Dec 2026" });
  });
  it("returns all rates without 'to'", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ rates: { EGP: 48.5, EUR: 0.9 } }), { status: 200 })));
    const out = JSON.parse(await byName("exchange_rate").run({ base: "USD" }));
    expect(out.rates.EGP).toBe(48.5);
  });
  it("rejects a base that is not 3 chars", async () => {
    await expect(byName("exchange_rate").run({ base: "US" })).rejects.toThrow();
    await expect(byName("exchange_rate").run({ base: "USDD" })).rejects.toThrow();
  });
});

describe("crypto_price", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it("returns CoinGecko prices", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ bitcoin: { usd: 90000, usd_24h_change: 1.5 } }), { status: 200 })));
    const out = JSON.parse(await byName("crypto_price").run({ ids: "bitcoin,ethereum" }));
    expect(out.bitcoin.usd).toBe(90000);
  });
  it("rejects bad ids", async () => {
    await expect(byName("crypto_price").run({ ids: "Bitcoin!" })).rejects.toThrow();
    await expect(byName("crypto_price").run({ ids: "" })).rejects.toThrow();
  });
});

describe("wikipedia", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it("returns the summary of the first match", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("action=query")) return new Response(JSON.stringify({ query: { search: [{ title: "Cairo" }] } }), { status: 200 });
      return new Response(JSON.stringify({ title: "Cairo", extract: "Cairo is the capital of Egypt.", content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/Cairo" } } }), { status: 200 });
    }));
    const out = JSON.parse(await byName("wikipedia").run({ topic: "Cairo" }));
    expect(out.title).toBe("Cairo");
    expect(out.extract).toContain("capital of Egypt");
    expect(out.url).toBe("https://en.wikipedia.org/wiki/Cairo");
  });
  it("throws when no article matches", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ query: { search: [] } }), { status: 200 })));
    await expect(byName("wikipedia").run({ topic: "zzzznothing" })).rejects.toThrow("No article found");
  });
  it("uses the requested language", async () => {
    let seenUrl = "";
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      seenUrl = url;
      if (url.includes("action=query")) return new Response(JSON.stringify({ query: { search: [{ title: "القاهرة" }] } }), { status: 200 });
      return new Response(JSON.stringify({ title: "القاهرة", extract: "x", content_urls: { desktop: { page: "https://ar.wikipedia.org/wiki/القاهرة" } } }), { status: 200 });
    }));
    await byName("wikipedia").run({ topic: "القاهرة", lang: "ar" });
    expect(seenUrl).toContain("ar.wikipedia.org");
    await expect(byName("wikipedia").run({ topic: "x", lang: "english" })).rejects.toThrow();
  });
});

describe("news_feed", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  const rss = `<rss><channel><item><title>Headline 1</title><link>https://example.com/1</link><pubDate>Fri, 11 Dec 2026</pubDate></item><item><title><![CDATA[Headline 2]]></title><link>https://example.com/2</link></item></channel></rss>`;
  it("parses an RSS feed", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(rss, { status: 200 })));
    const out = JSON.parse(await byName("news_feed").run({ url: "https://example.com/feed.xml" }));
    expect(out).toEqual([
      { title: "Headline 1", link: "https://example.com/1", date: "Fri, 11 Dec 2026" },
      { title: "Headline 2", link: "https://example.com/2", date: "" },
    ]);
  });
  it("uses Google News when no URL is given", async () => {
    let seenUrl = "";
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      seenUrl = url;
      return new Response(rss, { status: 200 });
    }));
    await byName("news_feed").run({ query: "gold" });
    expect(seenUrl).toContain("news.google.com/rss/search?q=gold");
  });
  it("caps at 15 items", async () => {
    const many = `<rss>${Array.from({ length: 20 }, (_, i) => `<item><title>T${i}</title><link>https://x/${i}</link></item>`).join("")}</rss>`;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(many, { status: 200 })));
    const out = JSON.parse(await byName("news_feed").run({ url: "https://example.com/feed.xml" }));
    expect(out).toHaveLength(15);
  });
});

describe("qr_code and current_time", () => {
  it("qr_code returns an image URL with the encoded text", async () => {
    const out = JSON.parse(await byName("qr_code").run({ text: "https://example.com" }));
    expect(out.image_url).toBe("https://api.qrserver.com/v1/create-qr-code/?size=400x400&data=https%3A%2F%2Fexample.com");
    expect(out.instruction).toContain("markdown image");
    await expect(byName("qr_code").run({ text: "" })).rejects.toThrow();
  });
  it("current_time returns the time in the requested zone", async () => {
    const out = JSON.parse(await byName("current_time").run({ timezone: "Africa/Cairo" }));
    expect(out.timezone).toBe("Africa/Cairo");
    expect(out.now).toContain(out.iso_utc.slice(0, 4));
    expect(out.iso_utc).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  });
  it("current_time defaults to UTC and rejects a bad zone", async () => {
    const out = JSON.parse(await byName("current_time").run({}));
    expect(out.timezone).toBe("UTC");
    await expect(byName("current_time").run({ timezone: "Mars/Olympus" })).rejects.toThrow();
  });
});
