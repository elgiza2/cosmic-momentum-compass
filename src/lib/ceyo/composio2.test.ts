import { afterEach, describe, expect, it, vi } from "vitest";
import { accounts, composio, connectAccount, connectWithOAuthApp, executeAction, findTools, isOAuthOnly, listToolkits, ownedAccount, toolkitSlug } from "./composio.server";

vi.mock("@/lib/keys/providerKey.server", () => ({
  getProviderKey: vi.fn(async () => "composio-key-123"),
}));

const providerKey = async () => (await import("@/lib/keys/providerKey.server")).getProviderKey as unknown as ReturnType<typeof vi.fn>;

describe("toolkitSlug", () => {
  it.each([
    ["google_sheets", "googlesheets"],
    ["google_docs", "googledocs"],
    ["google_calendar", "googlecalendar"],
    ["google_drive", "googledrive"],
    ["outlook", "outlook"],
    ["microsoft_outlook", "outlook"],
    ["google_forms", "googleforms"],
    ["airtable_oauth", "airtable"],
    ["shopify_developer_app", "shopify"],
    ["youtube_data_api", "youtube"],
    ["facebook_pages", "facebook"],
    ["instagram_business", "instagram"],
    [" Google_Sheets ", "googlesheets"],
    ["gmail", "gmail"],
    ["Slack", "slack"],
    ["my-app_v2", "myappv2"],
    ["App Name!", "appname"],
    ["NOTION", "notion"],
  ])("%j -> %j", (app, expected) => {
    expect(toolkitSlug(app)).toBe(expected);
  });
});

describe("composio", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it("calls the Composio API with the key and parses JSON", async () => {
    let seenUrl = "";
    let seenInit: RequestInit | undefined;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      seenUrl = url;
      seenInit = init;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }));
    const out = await composio("/tools", "GET");
    expect(out).toEqual({ ok: true });
    expect(seenUrl).toBe("https://backend.composio.dev/api/v3.1/tools");
    expect(seenInit?.headers).toMatchObject({ "x-api-key": "composio-key-123", "Content-Type": "application/json" });
  });
  it("posts a JSON body when given", async () => {
    let seenInit: RequestInit | undefined;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      seenInit = init;
      return new Response(JSON.stringify({}), { status: 200 });
    }));
    await composio("/x", "POST", { a: 1 });
    expect(seenInit?.method).toBe("POST");
    expect(seenInit?.body).toBe(JSON.stringify({ a: 1 }));
  });
  it("returns {} for a 204 response", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    expect(await composio("/x")).toEqual({});
  });
  it("throws a key error on 401 and a generic error otherwise", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 401 })));
    await expect(composio("/x")).rejects.toThrow("Composio needs a valid project API key");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500 })));
    await expect(composio("/x")).rejects.toThrow("Composio request failed (500)");
  });
  it("throws when no key is configured", async () => {
    (await providerKey()).mockResolvedValueOnce(null);
    await expect(composio("/x")).rejects.toThrow("Composio is not configured");
  });
});

describe("accounts", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  const items = [
    { id: "a1", user_id: "u1", toolkit: { slug: "gmail" }, alias: "Main Gmail", status: "ACTIVE" },
    { id: "a2", entity_id: "u1", appName: "slack", name: "Work Slack", status: "INACTIVE" },
    { id: "a3", user_id: "u2", toolkit: { slug: "gmail" }, alias: "Other", status: "ACTIVE" },
    { id: "a4", user_id: "u1", toolkit: { slug: "notion" }, status: "ACTIVE" },
  ];
  it("returns only the user's accounts, mapped to the shared shape", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items }), { status: 200 })));
    const out = await accounts("u1");
    expect(out).toEqual([
      { id: "a1", app: "gmail", label: "Main Gmail", status: "ACTIVE" },
      { id: "a2", app: "slack", label: "Work Slack", status: "INACTIVE" },
      { id: "a4", app: "notion", label: "a4", status: "ACTIVE" },
    ]);
  });
  it("returns [] when there are no items", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })));
    expect(await accounts("u1")).toEqual([]);
  });
});

describe("ownedAccount", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it("returns the matching account", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [{ id: "a1", user_id: "u1", toolkit: { slug: "gmail" }, alias: "G", status: "ACTIVE" }] }), { status: 200 })));
    expect(await ownedAccount("u1", "a1")).toEqual({ id: "a1", app: "gmail", label: "G", status: "ACTIVE" });
  });
  it("throws when the account is not the user's", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [] }), { status: 200 })));
    await expect(ownedAccount("u1", "a9")).rejects.toThrow("Account not found");
  });
});

describe("connectAccount", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  const route = (url: string) => {
    if (url.includes("/auth_configs?")) return new Response(JSON.stringify({ items: [{ id: "cfg-1", toolkit: { slug: "gmail" }, status: "ACTIVE" }] }), { status: 200 });
    if (url.includes("/connected_accounts/link")) return new Response(JSON.stringify({ link: "https://composio.dev/auth/abc" }), { status: 200 });
    return new Response(JSON.stringify({}), { status: 200 });
  };
  it("reuses an existing auth config and returns the link", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => route(url)));
    const result = await connectAccount("u1", "gmail", "https://app.example.com/cb");
    expect(result).toEqual({ url: "https://composio.dev/auth/abc" });
  });
  it("creates an auth config when none exists", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      calls.push(`${init.method ?? "GET"} ${url}`);
      if (url.includes("/auth_configs?")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
      if (url.endsWith("/auth_configs")) return new Response(JSON.stringify({ auth_config: { id: "cfg-new" } }), { status: 200 });
      if (url.includes("/connected_accounts/link")) return new Response(JSON.stringify({ redirect_url: "https://composio.dev/auth/new" }), { status: 200 });
      return new Response(JSON.stringify({}), { status: 200 });
    }));
    const result = await connectAccount("u1", "google_sheets", "https://app.example.com/cb");
    expect(result).toEqual({ url: "https://composio.dev/auth/new" });
    expect(calls.some((c) => c.includes("toolkit_slug=googlesheets"))).toBe(true);
  });
  it("rejects an empty app name and a non-https link", async () => {
    await expect(connectAccount("u1", "", "https://app.example.com/cb")).rejects.toThrow();
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("/auth_configs?")) return new Response(JSON.stringify({ items: [{ id: "cfg-1", toolkit: { slug: "gmail" }, status: "ACTIVE" }] }), { status: 200 });
      return new Response(JSON.stringify({ link: "http://insecure.example.com" }), { status: 200 });
    }));
    await expect(connectAccount("u1", "gmail", "https://app.example.com/cb")).rejects.toThrow("Authorization link unavailable");
  });
  it("falls back to a custom auth config when managed auth is rejected (own-key toolkit)", async () => {
    const bodies: any[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      if (url.includes("/auth_configs?")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
      if (url.includes("/toolkits/perplexityai")) return new Response(JSON.stringify({ slug: "perplexityai", auth_schemes: ["API_KEY"], composio_managed_auth_schemes: [] }), { status: 200 });
      if (url.endsWith("/auth_configs")) { bodies.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ auth_config: { id: "cfg-custom" } }), { status: 200 }); }
      if (url.includes("/connected_accounts/link")) return new Response(JSON.stringify({ link: "https://connect.composio.dev/link/abc" }), { status: 200 });
      return new Response(JSON.stringify({}), { status: 200 });
    }));
    const result = await connectAccount("u1", "perplexityai", "https://app.example.com/cb");
    expect(result).toEqual({ url: "https://connect.composio.dev/link/abc" });
    // No managed schemes reported, so only the custom config is attempted.
    expect(bodies).toEqual([{ toolkit: { slug: "perplexityai" }, auth_config: { type: "use_custom_auth", authScheme: "API_KEY", credentials: {}, restrict_to_following_tools: [] } }]);
  });
  it("tries managed first, then custom, when toolkit detail is unavailable", async () => {
    const types: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      if (url.includes("/auth_configs?")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
      if (url.includes("/toolkits/")) return new Response(JSON.stringify({ auth_schemes: ["BEARER_TOKEN", "API_KEY"] }), { status: 200 });
      if (url.endsWith("/auth_configs")) {
        const body = JSON.parse(String(init.body));
        types.push(body.auth_config.type);
        if (body.auth_config.type === "use_composio_managed_auth") return new Response(JSON.stringify({ error: "no managed auth" }), { status: 404 });
        expect(body.auth_config.authScheme).toBe("API_KEY");
        return new Response(JSON.stringify({ auth_config: { id: "cfg-custom" } }), { status: 200 });
      }
      if (url.includes("/connected_accounts/link")) return new Response(JSON.stringify({ link: "https://connect.composio.dev/link/xyz" }), { status: 200 });
      return new Response(JSON.stringify({}), { status: 200 });
    }));
    await expect(connectAccount("u1", "some_byo_app", "https://app.example.com/cb")).resolves.toEqual({ url: "https://connect.composio.dev/link/xyz" });
    expect(types).toEqual(["use_composio_managed_auth", "use_custom_auth"]);
  });
  it("reports unavailable only when both managed and custom creation fail", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("/auth_configs?")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
      if (url.includes("/toolkits/")) return new Response(JSON.stringify({ auth_schemes: ["API_KEY"] }), { status: 200 });
      if (url.endsWith("/auth_configs")) return new Response(JSON.stringify({ error: "nope" }), { status: 404 });
      return new Response(JSON.stringify({}), { status: 200 });
    }));
    await expect(connectAccount("u1", "broken_app", "https://app.example.com/cb")).rejects.toThrow("This app can't be connected yet");
  });
  it("throws when the app has no authorization setup", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("/auth_configs?")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
      if (url.endsWith("/auth_configs")) return new Response(JSON.stringify({}), { status: 200 });
      return new Response(JSON.stringify({}), { status: 200 });
    }));
    await expect(connectAccount("u1", "gmail", "https://app.example.com/cb")).rejects.toThrow("This app can't be connected yet");
  });
});

describe("findTools", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it("maps the tool list", async () => {
    let seenUrl = "";
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      seenUrl = url;
      return new Response(JSON.stringify({ items: [{ slug: "GMAIL_FETCH_EMAILS", name: "Fetch", description: "d", input_parameters: { a: 1 } }] }), { status: 200 });
    }));
    const out = await findTools("gmail", "fetch emails");
    expect(seenUrl).toContain("/tools?toolkit_slug=gmail&search=fetch%20emails&limit=20");
    expect(out).toEqual([{ slug: "GMAIL_FETCH_EMAILS", name: "Fetch", description: "d", input_parameters: { a: 1 } }]);
  });
});

describe("executeAction", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  const route = (url: string) => {
    if (url.includes("/connected_accounts?")) return new Response(JSON.stringify({ items: [{ id: "acc-1", user_id: "u1", toolkit: { slug: "gmail" }, alias: "G", status: "ACTIVE" }] }), { status: 200 });
    if (url.includes("/tools/GMAIL_FETCH_EMAILS")) return new Response(JSON.stringify({ toolkit: { slug: "gmail" } }), { status: 200 });
    if (url.includes("/tools/execute/")) return new Response(JSON.stringify({ successful: true, data: { count: 3 } }), { status: 200 });
    return new Response(JSON.stringify({}), { status: 200 });
  };
  const input = { account_id: "acc-1", tool_slug: "GMAIL_FETCH_EMAILS", arguments: { max_results: 5 } };
  it("executes the action and returns the result", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => route(url)));
    const out = await executeAction("u1", input);
    expect(out).toEqual({ successful: true, data: { count: 3 } });
  });
  it("rejects an invalid action input", async () => {
    await expect(executeAction("u1", { account_id: "", tool_slug: "X", arguments: {} })).rejects.toThrow();
  });
  it("refuses an inactive account", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("/connected_accounts?")) return new Response(JSON.stringify({ items: [{ id: "acc-1", user_id: "u1", toolkit: { slug: "gmail" }, alias: "G", status: "DISCONNECTED" }] }), { status: 200 });
      return new Response(JSON.stringify({}), { status: 200 });
    }));
    await expect(executeAction("u1", input)).rejects.toThrow("Account is not active");
  });
  it("refuses a tool from another app", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("/connected_accounts?")) return new Response(JSON.stringify({ items: [{ id: "acc-1", user_id: "u1", toolkit: { slug: "gmail" }, alias: "G", status: "ACTIVE" }] }), { status: 200 });
      if (url.includes("/tools/GMAIL_FETCH_EMAILS")) return new Response(JSON.stringify({ toolkit: { slug: "slack" } }), { status: 200 });
      return new Response(JSON.stringify({}), { status: 200 });
    }));
    await expect(executeAction("u1", input)).rejects.toThrow("Tool does not belong to this account's app");
  });
  it("throws the provider's error when the action fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("/connected_accounts?")) return new Response(JSON.stringify({ items: [{ id: "acc-1", user_id: "u1", toolkit: { slug: "gmail" }, alias: "G", status: "ACTIVE" }] }), { status: 200 });
      if (url.includes("/tools/GMAIL_FETCH_EMAILS")) return new Response(JSON.stringify({ toolkit: { slug: "gmail" } }), { status: 200 });
      if (url.includes("/tools/execute/")) return new Response(JSON.stringify({ successful: false, error: "Quota exceeded" }), { status: 200 });
      return new Response(JSON.stringify({}), { status: 200 });
    }));
    await expect(executeAction("u1", input)).rejects.toThrow("Quota exceeded");
  });
});

describe("listToolkits", () => {
  afterEach(() => { vi.restoreAllMocks(); });
  it("paginates the full catalog, maps fields and auth types, and caches", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      calls.push(url);
      if (url.includes("cursor=page2")) return new Response(JSON.stringify({ items: [
        { slug: "notion", name: "Notion", meta: { description: "Notes", logo: "https://logo.example.com/notion.png", app_url: "https://www.notion.so/product", categories: [{ name: "Productivity" }] }, auth_schemes: ["OAUTH2"] },
        { slug: "gmail", name: "Gmail duplicate", auth_schemes: ["OAUTH2"] },
      ] }), { status: 200 });
      return new Response(JSON.stringify({ next_cursor: "page2", items: [
        { slug: "gmail", name: "Gmail", meta: { description: "Mail", logo: "https://logo.example.com/gmail.png", app_url: "https://mail.google.com/", categories: [{ name: "Communication" }] }, composio_managed_auth_schemes: ["OAUTH2"] },
        { slug: "byok_only", name: "BYOK Only", meta: {}, auth_schemes: ["API_KEY"], composio_managed_auth_schemes: [] },
        { slug: "free_tool", name: "Free Tool", meta: {}, no_auth: true, auth_schemes: [], composio_managed_auth_schemes: [] },
        { slug: "no_schemes", name: "No Schemes", meta: {}, auth_schemes: [], composio_managed_auth_schemes: [] },
        { slug: "oauth_only", name: "OAuth Only", meta: {}, auth_schemes: ["OAUTH2"], composio_managed_auth_schemes: [] },
        { slug: "", name: "Broken" },
      ] }), { status: 200 });
    }));
    const items = await listToolkits(1_000_000);
    expect(items.map((i) => i.slug)).toEqual(["byok_only", "free_tool", "gmail", "no_schemes", "notion", "oauth_only"]);
    expect(items.find((i) => i.slug === "oauth_only")).toMatchObject({ available: true, authType: "oauth_app" });
    expect(items.find((i) => i.slug === "gmail")).toMatchObject({ name: "Gmail", available: true, authType: "managed", categories: ["Communication"], domain: "mail.google.com" });
    // Official website domain comes from meta.app_url (favicon source), www stripped.
    expect(items.find((i) => i.slug === "notion")?.domain).toBe("notion.so");
    expect(items.find((i) => i.slug === "byok_only")?.domain).toBeUndefined();
    // Own-key toolkits connect via a custom auth config: available, flagged.
    expect(items.find((i) => i.slug === "byok_only")).toMatchObject({ available: true, authType: "own_credentials" });
    expect(items.find((i) => i.slug === "free_tool")).toMatchObject({ available: true, authType: "no_auth" });
    expect(items.find((i) => i.slug === "no_schemes")?.available).toBe(false);
    expect(calls).toHaveLength(2);
    const again = await listToolkits(1_000_000 + 60_000);
    expect(again).toBe(items);
    expect(calls).toHaveLength(2);
  });
});

describe("OAuth-only toolkits (per-user developer app)", () => {
  afterEach(() => { vi.restoreAllMocks(); });
  const detail = (schemes: string[], managed: string[] = []) => new Response(JSON.stringify({ slug: "twitter", auth_schemes: schemes, composio_managed_auth_schemes: managed, meta: { docs_url: "https://developer.example.com/apps" } }), { status: 200 });
  it("detects OAuth-only scheme sets", () => {
    expect(isOAuthOnly(["OAUTH2"], [])).toBe(true);
    expect(isOAuthOnly(["OAUTH1", "OAUTH2"], null)).toBe(true);
    expect(isOAuthOnly(["OAUTH2", "API_KEY"], [])).toBe(false);
    expect(isOAuthOnly(["OAUTH2"], ["OAUTH2"])).toBe(false);
    expect(isOAuthOnly([], [])).toBe(false);
  });
  it("returns a typed needsOAuthApp result instead of failing or reusing others' configs", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      calls.push(url);
      if (url.includes("/toolkits/twitter")) return detail(["OAUTH2"]);
      // Another user's per-user config exists and must NOT be reused.
      if (url.includes("/auth_configs?")) return new Response(JSON.stringify({ items: [{ id: "cfg-other", name: "ceyo-u-deadbeef1234-twitter", toolkit: { slug: "twitter" }, status: "ACTIVE" }] }), { status: 200 });
      return new Response(JSON.stringify({}), { status: 200 });
    }));
    const result = await connectAccount("u1", "twitter", "https://app.example.com/cb", { get: async () => null, set: async () => {} });
    expect(result).toEqual({ needsOAuthApp: { slug: "twitter", scheme: "OAUTH2", fields: [{ name: "client_id", label: "Client ID" }, { name: "client_secret", label: "Client Secret", secret: true }], docsUrl: "https://developer.example.com/apps" } });
    expect(calls.some((c) => c.includes("/connected_accounts/link"))).toBe(false);
  });
  it("reuses this user's stored config without asking for credentials again", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      if (url.includes("/toolkits/twitter")) return detail(["OAUTH2"]);
      if (url.includes("/connected_accounts/link")) {
        expect(JSON.parse(String(init.body)).auth_config_id).toBe("cfg-mine");
        return new Response(JSON.stringify({ link: "https://connect.composio.dev/link/mine" }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }));
    const result = await connectAccount("u1", "twitter", "https://app.example.com/cb", { get: async () => "cfg-mine", set: async () => {} });
    expect(result).toEqual({ url: "https://connect.composio.dev/link/mine" });
  });
  it("creates a per-user config, stores only its id, and never returns/logs the secret", async () => {
    const bodies: any[] = [];
    const stored: Record<string, string> = {};
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      if (url.includes("/toolkits/twitter")) return detail(["OAUTH2"]);
      if (url.endsWith("/auth_configs")) { bodies.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ auth_config: { id: "cfg-new" } }), { status: 200 }); }
      if (url.includes("/connected_accounts/link")) return new Response(JSON.stringify({ link: "https://connect.composio.dev/link/new" }), { status: 200 });
      return new Response(JSON.stringify({}), { status: 200 });
    }));
    const result = await connectWithOAuthApp("user-42", "twitter", "my-client-id", "super-secret-value", "https://app.example.com/cb", {
      get: async () => null,
      set: async (slug, id) => { stored[slug] = id; },
    });
    expect(result).toEqual({ url: "https://connect.composio.dev/link/new" });
    expect(JSON.stringify(result)).not.toContain("super-secret-value");
    expect(stored).toEqual({ twitter: "cfg-new" });
    expect(JSON.stringify(stored)).not.toContain("super-secret-value");
    expect(bodies).toHaveLength(1);
    expect(bodies[0].auth_config).toMatchObject({ type: "use_custom_auth", authScheme: "OAUTH2", credentials: { client_id: "my-client-id", client_secret: "super-secret-value" } });
    expect(bodies[0].auth_config.name).toMatch(/^ceyo-u-[0-9a-f]{12}-twitter$/);
    expect(bodies[0].auth_config.name).not.toContain("user-42");
    expect(log.mock.calls.flat().join(" ")).not.toContain("super-secret-value");
  });
  it("retries without the name field and fails friendly on bad credentials", async () => {
    let attempts = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      if (url.includes("/toolkits/twitter")) return detail(["OAUTH2"]);
      if (url.endsWith("/auth_configs")) {
        attempts++;
        const body = JSON.parse(String(init.body));
        if (body.auth_config.name) return new Response(JSON.stringify({ error: "unknown field" }), { status: 400 });
        return new Response(JSON.stringify({ auth_config: { id: "cfg-noname" } }), { status: 200 });
      }
      if (url.includes("/connected_accounts/link")) return new Response(JSON.stringify({ link: "https://connect.composio.dev/link/noname" }), { status: 200 });
      return new Response(JSON.stringify({}), { status: 200 });
    }));
    await expect(connectWithOAuthApp("user-43", "twitter", "id", "secret", "https://app.example.com/cb")).resolves.toEqual({ url: "https://connect.composio.dev/link/noname" });
    expect(attempts).toBe(2);
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("/toolkits/twitter")) return detail(["OAUTH2"]);
      return new Response(JSON.stringify({ error: "bad credentials" }), { status: 400 });
    }));
    await expect(connectWithOAuthApp("user-44", "twitter", "id", "wrong", "https://app.example.com/cb")).rejects.toThrow("Check the Client ID and Client Secret");
    await expect(connectWithOAuthApp("user-44", "twitter", "", "x", "https://app.example.com/cb")).rejects.toThrow();
  });
});
