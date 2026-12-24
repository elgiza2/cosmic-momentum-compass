import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { buildCapiPayload, metaIdsFromAttribution, resolveTestEventCode, sanitizeMetaBrowserIds, sendMetaCapiEvent } from "./metaCapi.server";

const sha = (v: string) => createHash("sha256").update(v.trim().toLowerCase()).digest("hex");
type Payload = { data: Array<Record<string, any>>; test_event_code?: string };
const first = (p: unknown) => (p as Payload).data[0];

describe("buildCapiPayload", () => {
  it("Purchase carries order value/currency, hashed email+external_id, dedup event_id", () => {
    const p = buildCapiPayload({
      eventName: "Purchase", eventId: "order-1", value: 350, currency: "egp",
      contentName: "Ceyo plus", contentId: "plus-monthly",
      email: " Buyer@Example.com ", externalId: "user-uuid",
      fbclid: "IwAR0abc", fbclidAt: "2026-12-20T10:00:00.000Z",
      fbp: "fb.1.1766000000000.123456789", eventTime: 1766500000,
    }) as Payload;
    const e = first(p);
    expect(e.event_name).toBe("Purchase");
    expect(e.event_id).toBe("order-1");
    expect(e.custom_data).toMatchObject({ value: 350, currency: "EGP", content_ids: ["plus-monthly"], num_items: 1 });
    expect(e.user_data.em).toEqual([sha("buyer@example.com")]);
    expect(e.user_data.external_id).toEqual([sha("user-uuid")]);
    expect(e.user_data.fbp).toBe("fb.1.1766000000000.123456789");
    // fbc timestamp is the click time, not the purchase time.
    expect(e.user_data.fbc).toBe(`fb.1.${Date.parse("2026-12-20T10:00:00.000Z")}.IwAR0abc`);
    expect(JSON.stringify(p)).not.toContain("Buyer@Example.com");
    expect(p.test_event_code).toBeUndefined();
  });

  it("raw _fbc wins over fbclid rebuild; junk browser ids are dropped", () => {
    const e = first(buildCapiPayload({
      eventName: "CompleteRegistration", eventId: "signup-u1",
      fbclid: "IwAR0abc", fbc: "fb.1.1766000000000.IwAR0xyz", fbp: "not-a-fbp",
    }));
    expect(e.user_data.fbc).toBe("fb.1.1766000000000.IwAR0xyz");
    expect(e.user_data.fbp).toBeUndefined();
  });

  it("value without a valid currency is omitted, never sent unpaired", () => {
    const e = first(buildCapiPayload({ eventName: "InitiateCheckout", eventId: "c1", value: 1, currency: "EURO" }));
    expect(e.custom_data.value).toBeUndefined();
    expect(e.custom_data.currency).toBeUndefined();
  });

  it("test_event_code is included only when configured", () => {
    const p = buildCapiPayload({ eventName: "Purchase", eventId: "o", value: 1, currency: "USD" }, "TEST123") as Payload;
    expect(p.test_event_code).toBe("TEST123");
  });
});

describe("metaIdsFromAttribution (consent gate)", () => {
  it("no record / empty record is not consent", () => {
    expect(metaIdsFromAttribution(null).consent).toBe(false);
    expect(metaIdsFromAttribution({}).consent).toBe(false);
    expect(metaIdsFromAttribution({ consent: false }).consent).toBe(false);
  });
  it("consent flag with browser ids (organic buyer)", () => {
    const ids = metaIdsFromAttribution({ consent: true, fbp: "fb.1.1766000000000.42", fbc: "junk" });
    expect(ids).toMatchObject({ consent: true, fbp: "fb.1.1766000000000.42", fbc: null, fbclid: null });
  });
  it("legacy touch record is consent and yields fbclid + click time, last first", () => {
    const ids = metaIdsFromAttribution({
      first: { fbclid: "FirstClick", at: "2026-12-01T00:00:00.000Z", landing_path: "/" },
      last: { utm_source: "facebook", at: "2026-12-10T00:00:00.000Z", landing_path: "/pricing" },
    });
    expect(ids.consent).toBe(true);
    expect(ids.fbclid).toBe("FirstClick");
    expect(ids.fbclidAt).toBe("2026-12-01T00:00:00.000Z");
  });
  it("explicit consent:false wins over stored touches; empty touch is not consent", () => {
    expect(metaIdsFromAttribution({ consent: false, first: { fbclid: "X", at: "2026-12-01T00:00:00.000Z" } }).consent).toBe(false);
    expect(metaIdsFromAttribution({ first: {}, last: {} }).consent).toBe(false);
  });
  it("sanitizeMetaBrowserIds rejects oversized/junk values", () => {
    expect(sanitizeMetaBrowserIds({ fbp: `fb.1.1766000000000.${"9".repeat(40)}`, fbc: 42 })).toEqual({ fbp: null, fbc: null });
  });
});

describe("sendMetaCapiEvent", () => {
  const purchase = { eventName: "Purchase" as const, eventId: "order-9", value: 1, currency: "USD" };

  it("no token is a no-op with reason not_configured (no fetch)", async () => {
    const fetchImpl = vi.fn();
    await expect(sendMetaCapiEvent(purchase, fetchImpl as never, {})).resolves.toEqual({ sent: false, reason: "not_configured" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("Purchase without value/currency never reaches Meta", async () => {
    const fetchImpl = vi.fn();
    const r = await sendMetaCapiEvent({ eventName: "Purchase", eventId: "o", value: 0, currency: "USD" }, fetchImpl as never, { META_CAPI_ACCESS_TOKEN: "t" });
    expect(r).toEqual({ sent: false, reason: "invalid_value_currency" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends to the dataset endpoint with test code only inside its window; token in header, never URL/body", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    const r = await sendMetaCapiEvent(purchase, fetchImpl as never, {
      META_CAPI_ACCESS_TOKEN: "tok", META_CAPI_TEST_EVENT_CODE: "TEST12345",
      META_CAPI_TEST_EVENT_UNTIL: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    });
    expect(r.sent).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, { body: string; headers: Record<string,string> }];
    expect(url).toContain("/1474535754148962/events");
    expect(url).not.toContain("tok");
    expect(init.headers.authorization).toBe("Bearer tok");
    expect(JSON.parse(init.body).test_event_code).toBe("TEST12345");
    expect(init.body).not.toContain("tok");
  });

  it("forgotten/expired test code cannot leak into production: sent as production, no test_event_code", async () => {
    for (const env of [
      { META_CAPI_TEST_EVENT_CODE: "TEST12345" },
      { META_CAPI_TEST_EVENT_CODE: "TEST12345", META_CAPI_TEST_EVENT_UNTIL: new Date(Date.now() - 1000).toISOString() },
      { META_CAPI_TEST_EVENT_CODE: "TEST12345", META_CAPI_TEST_EVENT_UNTIL: new Date(Date.now() + 24 * 3600 * 1000).toISOString() },
      { META_CAPI_TEST_EVENT_CODE: "junk", META_CAPI_TEST_EVENT_UNTIL: new Date(Date.now() + 60000).toISOString() },
    ]) {
      expect(resolveTestEventCode(env)).toBeUndefined();
      const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
      const r = await sendMetaCapiEvent(purchase, fetchImpl as never, { META_CAPI_ACCESS_TOKEN: "tok", ...env });
      expect(r.sent).toBe(true);
      const [, init] = fetchImpl.mock.calls[0] as unknown as [string, { body: string }];
      expect(JSON.parse(init.body).test_event_code).toBeUndefined();
    }
  });

  it("wrong dataset id is refused, not silently sent elsewhere", async () => {
    const fetchImpl = vi.fn();
    const r = await sendMetaCapiEvent(purchase, fetchImpl as never, { META_CAPI_ACCESS_TOKEN: "t", META_CAPI_DATASET_ID: "999999999999999" });
    expect(r).toEqual({ sent: false, reason: "dataset_mismatch" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("Meta rejection returns http_<status> for the caller alert hook", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: { code: 190, message: "Invalid OAuth access token" } }), { status: 400 }));
    const r = await sendMetaCapiEvent(purchase, fetchImpl as never, { META_CAPI_ACCESS_TOKEN: "bad" });
    expect(r).toEqual({ sent: false, reason: "http_400" });
  });

  it("network failure is caught, never thrown into settlement", async () => {
    const fetchImpl = vi.fn(async () => { throw new Error("down"); });
    await expect(sendMetaCapiEvent(purchase, fetchImpl as never, { META_CAPI_ACCESS_TOKEN: "t" }))
      .resolves.toEqual({ sent: false, reason: "network_error" });
  });
});
