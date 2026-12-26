import { describe, expect, it } from "vitest";
import { healthResponse } from "./server";

describe("/api/health", () => {
  it("returns real JSON liveness, uncached", async () => {
    const res = healthResponse(new Request("https://app.ceyo.si/api/health"));
    expect(res?.status).toBe(200);
    expect(res?.headers.get("content-type")).toContain("application/json");
    expect(res?.headers.get("cache-control")).toBe("no-store");
    const body = await res!.json();
    expect(body.ok).toBe(true);
    expect(body.service).toBe("ceyo");
  });

  it("supports HEAD and rejects other methods", () => {
    expect(healthResponse(new Request("https://ceyo.si/api/health", { method: "HEAD" }))?.status).toBe(200);
    expect(healthResponse(new Request("https://ceyo.si/api/health", { method: "POST" }))?.status).toBe(405);
  });

  it("ignores other paths", () => {
    expect(healthResponse(new Request("https://ceyo.si/api/healthz"))).toBeNull();
    expect(healthResponse(new Request("https://ceyo.si/pricing"))).toBeNull();
  });
});
