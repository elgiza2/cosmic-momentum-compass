import { describe, expect, it } from "vitest";
import { configStatus } from "@/lib/configStatus";

describe("configStatus", () => {
  it("does not require a Lovable account for server configuration", () => {
    expect(configStatus({ SUPABASE_URL: "https://example.com", SUPABASE_PUBLISHABLE_KEY: "public-fixture", SUPABASE_SERVICE_ROLE_KEY: "public-test-only", TELEGRAM_ADMIN_IDS: "123" }).ready).toBe(true);
  });
  it("accepts CEYO_* aliases (Lovable reserves SUPABASE_* secret names)", () => {
    const r = configStatus({ CEYO_SUPABASE_URL: "https://example.com", SUPABASE_PUBLISHABLE_KEY: "public-fixture", CEYO_SERVICE_ROLE_KEY: "public-test-only", TELEGRAM_ADMIN_IDS: "123" });
    expect(r.ready).toBe(true);
    expect(r.settings.SUPABASE_URL).toBe(true);
    expect(r.settings.SUPABASE_SERVICE_ROLE_KEY).toBe(true);
  });
  it("accepts VITE_* public aliases and does not require Telegram alert routing", () => {
    const r = configStatus({
      VITE_SUPABASE_URL: "https://example.com",
      VITE_SUPABASE_PUBLISHABLE_KEY: "public-fixture",
      CEYO_SERVICE_ROLE_KEY: "public-test-only",
    });
    expect(r.ready).toBe(true);
    expect(r.settings).toEqual({
      SUPABASE_URL: true,
      SUPABASE_PUBLISHABLE_KEY: true,
      SUPABASE_SERVICE_ROLE_KEY: true,
    });
    expect(r.integrations.TELEGRAM_ADMIN_IDS).toBe(false);
  });
  it("still reports not ready when the service role is missing behind VITE_* aliases", () => {
    const r = configStatus({
      VITE_SUPABASE_URL: "https://example.com",
      VITE_SUPABASE_PUBLISHABLE_KEY: "public-fixture",
    });
    expect(r.ready).toBe(false);
    expect(r.settings.SUPABASE_SERVICE_ROLE_KEY).toBe(false);
  });
  it("reports optional integration env presence without affecting ready", () => {
    const r = configStatus({ SUPABASE_URL: "https://x", SUPABASE_PUBLISHABLE_KEY: "k", SUPABASE_SERVICE_ROLE_KEY: "s", TELEGRAM_ADMIN_IDS: "1", SVIX_API_KEY: "svix-fixture-value", KEIKI_WEBHOOK_SECRET: "keiki-fixture-value" });
    expect(r.ready).toBe(true);
    expect(r.integrations.SVIX_API_KEY).toBe(true);
    expect(r.integrations.KEIKI_WEBHOOK_SECRET).toBe(true);
    expect(r.integrations.TELEGRAM_ADMIN_IDS).toBe(true);
    expect(r.integrations.HATCHET_CLIENT_TOKEN).toBe(false);
    expect(r.integrations.MONGODB_URI).toBe(false);
    expect(JSON.stringify(r)).not.toContain("svix-fixture-value");
  });
  it("reports a missing service role key without exposing values", () => {
    const r = configStatus({ SUPABASE_URL: "https://x", SUPABASE_SERVICE_ROLE_KEY: "" });
    expect(r.ready).toBe(false);
    expect(r.settings.SUPABASE_SERVICE_ROLE_KEY).toBe(false);
    expect(r.settings.SUPABASE_URL).toBe(true);
    expect(JSON.stringify(r)).not.toContain("https://x");
  });
});
