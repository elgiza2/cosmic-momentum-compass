import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** longrun core.server: start/keepalive/status/stop for Browser Use sessions. */

const fixture = vi.hoisted(() => ({
  user: { id: "u1" } as { id: string } | null,
  authError: null as Error | null,
  maybeSingle: {} as Record<string, { data: unknown }>,
  single: {} as Record<string, { data: unknown; error: unknown }>,
  inserts: [] as Array<{ table: string; row: unknown }>,
  updates: [] as Array<{ table: string; patch: unknown }>,
  eventCount: 0,
  fetchCalls: [] as Array<{ url: string; init: RequestInit }>,
  taskCreate: { ok: true, status: 200, body: { id: "task-1" } } as { ok: boolean; status: number; body: unknown },
  taskGet: { ok: true, status: 200, body: { id: "task-1", status: "running", sessionId: "sess-1", steps: [] } } as { ok: boolean; status: number; body: unknown },
  sessionGet: { ok: true, status: 200, body: { liveUrl: "https://live.example/sess-1" } } as { ok: boolean; status: number; body: unknown },
  stopOk: true,
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: {
      getUser: async () => ({ data: { user: fixture.user }, error: fixture.authError }),
    },
    from: (table: string) => {
      const chain: any = { count: fixture.eventCount };
      chain.select = () => chain;
      chain.eq = () => chain;
      chain.order = () => chain;
      chain.limit = () => chain;
      chain.single = async () => fixture.single[table] ?? { data: null, error: null };
      chain.maybeSingle = async () => fixture.maybeSingle[table] ?? { data: null };
      chain.insert = (row: unknown) => {
        fixture.inserts.push({ table, row });
        return chain;
      };
      chain.update = (patch: unknown) => {
        fixture.updates.push({ table, patch });
        return chain;
      };
      return chain;
    },
  }),
}));

import { handleLongRun } from "./core.server";

const runRow = (over: Record<string, unknown> = {}) => ({
  id: "run-1",
  user_id: "u1",
  goal: "book a flight",
  status: "running",
  phase: "working",
  external_run_id: "task-1",
  live_view_url: null,
  ...over,
});

beforeEach(() => {
  fixture.user = { id: "u1" };
  fixture.authError = null;
  fixture.maybeSingle = {
    provider_api_keys: { data: { api_key: "bu-key-1" } },
    long_runs: { data: runRow() },
  };
  fixture.single = {
    long_runs: { data: runRow(), error: null },
  };
  fixture.inserts = [];
  fixture.updates = [];
  fixture.eventCount = 0;
  fixture.fetchCalls = [];
  fixture.taskCreate = { ok: true, status: 200, body: { id: "task-1" } };
  fixture.taskGet = { ok: true, status: 200, body: { id: "task-1", status: "running", sessionId: "sess-1", steps: [] } };
  fixture.sessionGet = { ok: true, status: 200, body: { liveUrl: "https://live.example/sess-1" } };
  fixture.stopOk = true;
  vi.stubEnv("SUPABASE_URL", "https://db.example");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  vi.stubEnv("BROWSER_USE_API_KEY", "");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      fixture.fetchCalls.push({ url, init });
      if (url.endsWith("/tasks") && init.method === "POST") {
        return new Response(JSON.stringify(fixture.taskCreate.body), { status: fixture.taskCreate.status });
      }
      if (url.includes("/tasks/") && init.method === "PATCH") {
        return new Response("{}", { status: fixture.stopOk ? 200 : 500 });
      }
      if (url.includes("/tasks/")) {
        return new Response(JSON.stringify(fixture.taskGet.body), { status: fixture.taskGet.status });
      }
      if (url.includes("/sessions/")) {
        return new Response(JSON.stringify(fixture.sessionGet.body), { status: fixture.sessionGet.status });
      }
      return new Response("{}", { status: 404 });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("handleLongRun — auth and routing", () => {
  it("throws when the server is not configured", async () => {
    vi.stubEnv("SUPABASE_URL", "");
    await expect(handleLongRun({ action: "status", token: "t" })).rejects.toThrow("Server misconfigured");
    vi.stubEnv("SUPABASE_URL", "https://db.example");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    await expect(handleLongRun({ action: "status", token: "t" })).rejects.toThrow("Server misconfigured");
  });
  it("returns 401 without a token", async () => {
    expect(await handleLongRun({ action: "status" })).toEqual({ status: 401, body: { error: "Sign in required" } });
    expect(await handleLongRun(null)).toEqual({ status: 401, body: { error: "Sign in required" } });
  });
  it("returns 401 when the token is invalid", async () => {
    fixture.user = null;
    expect(await handleLongRun({ action: "status", token: "bad" })).toEqual({ status: 401, body: { error: "Sign in required" } });
    fixture.user = { id: "u1" };
    fixture.authError = new Error("bad token");
    expect(await handleLongRun({ action: "status", token: "bad" })).toEqual({ status: 401, body: { error: "Sign in required" } });
  });
  it("returns 400 for an unknown action", async () => {
    expect(await handleLongRun({ action: "explode" as never, token: "t" })).toEqual({ status: 400, body: { error: "Unknown action" } });
    expect(await handleLongRun({ token: "t" } as never)).toEqual({ status: 400, body: { error: "Unknown action" } });
  });
});

describe("handleLongRun — start", () => {
  it("rejects an empty goal", async () => {
    expect(await handleLongRun({ action: "start", token: "t", goal: "   " })).toEqual({ status: 400, body: { error: "Empty goal" } });
    expect(await handleLongRun({ action: "start", token: "t" })).toEqual({ status: 400, body: { error: "Empty goal" } });
    expect(fixture.fetchCalls).toHaveLength(0);
  });
  it("starts a run: inserts the row, creates the task, syncs the live url", async () => {
    const res = await handleLongRun({ action: "start", token: "t", goal: "book a flight", conversation_id: "conv-1" });
    expect(res.status).toBe(200);
    expect((res.body as { ok: boolean }).ok).toBe(true);
    const insert = fixture.inserts.find((i) => i.table === "long_runs");
    expect(insert!.row).toMatchObject({
      user_id: "u1",
      conversation_id: "conv-1",
      goal: "book a flight",
      status: "queued",
      provider: "browser-use",
    });
    const create = fixture.fetchCalls.find((c) => c.url.endsWith("/tasks"));
    expect(create!.init.method).toBe("POST");
    expect(JSON.parse(create!.init.body as string)).toEqual({ task: "book a flight" });
    expect((create!.init.headers as Record<string, string>)["X-Browser-Use-API-Key"]).toBe("bu-key-1");
    // getTask fetched the task and its session for the live url.
    expect(fixture.fetchCalls.some((c) => c.url.includes("/sessions/sess-1"))).toBe(true);
    const update = fixture.updates.find((u) => u.table === "long_runs");
    expect(update!.patch).toMatchObject({
      status: "running",
      phase: "working",
      external_run_id: "task-1",
      live_view_url: "https://live.example/sess-1",
    });
    const event = fixture.inserts.find((i) => i.table === "long_run_events");
    expect((event!.row as Record<string, unknown>).title).toBe("Computer session started");
  });
  it("uses the env key when the pool has none", async () => {
    fixture.maybeSingle.provider_api_keys = { data: null };
    vi.stubEnv("BROWSER_USE_API_KEY", "env-bu-key");
    await handleLongRun({ action: "start", token: "t", goal: "book a flight" });
    const create = fixture.fetchCalls.find((c) => c.url.endsWith("/tasks"));
    expect((create!.init.headers as Record<string, string>)["X-Browser-Use-API-Key"]).toBe("env-bu-key");
  });
  it("returns 502 when no provider key exists anywhere", async () => {
    fixture.maybeSingle.provider_api_keys = { data: null };
    const res = await handleLongRun({ action: "start", token: "t", goal: "book a flight" });
    expect(res.status).toBe(502);
    expect((res.body as { error: string }).error).toBe("Computer provider is not configured yet");
    const update = fixture.updates.find((u) => u.table === "long_runs");
    expect((update!.patch as Record<string, unknown>).status).toBe("error");
  });
  it("returns 502 with the provider detail when task creation fails", async () => {
    fixture.taskCreate = { ok: false, status: 400, body: { detail: "bad goal" } };
    const res = await handleLongRun({ action: "start", token: "t", goal: "book a flight" });
    expect(res.status).toBe(502);
    expect((res.body as { error: string }).error).toBe("bad goal");
  });
  it("returns 502 with a generic message when creation fails without detail", async () => {
    fixture.taskCreate = { ok: false, status: 500, body: {} };
    const res = await handleLongRun({ action: "start", token: "t", goal: "book a flight" });
    expect(res.status).toBe(502);
    expect((res.body as { error: string }).error).toBe("Provider HTTP 500");
  });
  it("returns 500 when the run insert fails", async () => {
    fixture.single.long_runs = { data: null, error: new Error("insert boom") };
    // The insert path returns .single() — mock it to carry the error.
    const res = await handleLongRun({ action: "start", token: "t", goal: "book a flight" });
    expect(res.status).toBe(500);
    expect((res.body as { error: string }).error).toBe("insert boom");
  });
});

describe("handleLongRun — status / keepalive sync", () => {
  it("returns 404 for an unknown run", async () => {
    fixture.maybeSingle.long_runs = { data: null };
    expect(await handleLongRun({ action: "status", token: "t", run_id: "nope" })).toEqual({ status: 404, body: { error: "Unknown run" } });
    expect(await handleLongRun({ action: "keepalive", token: "t" })).toEqual({ status: 404, body: { error: "Unknown run" } });
  });
  it("does not sync a finished run", async () => {
    fixture.maybeSingle.long_runs = { data: runRow({ status: "done" }) };
    const res = await handleLongRun({ action: "status", token: "t", run_id: "run-1" });
    expect(res.status).toBe(200);
    expect(fixture.fetchCalls).toHaveLength(0);
    expect((res.body as { run: Record<string, unknown> }).run.status).toBe("done");
  });
  it.each(["done", "error", "canceled"])("does not sync a %s run", async (status) => {
    fixture.maybeSingle.long_runs = { data: runRow({ status }) };
    await handleLongRun({ action: "status", token: "t", run_id: "run-1" });
    expect(fixture.fetchCalls).toHaveLength(0);
  });
  it("does not sync a run with no external id", async () => {
    fixture.maybeSingle.long_runs = { data: runRow({ external_run_id: null }) };
    const res = await handleLongRun({ action: "status", token: "t", run_id: "run-1" });
    expect(res.status).toBe(200);
    expect(fixture.fetchCalls).toHaveLength(0);
  });
  it("returns the run unchanged when the provider has no task", async () => {
    fixture.taskGet = { ok: false, status: 404, body: {} };
    const res = await handleLongRun({ action: "status", token: "t", run_id: "run-1" });
    expect(res.status).toBe(200);
    expect((res.body as { run: Record<string, unknown> }).run.status).toBe("running");
    expect(fixture.updates).toHaveLength(0);
  });
  it.each([
    ["created", "queued", "Computer is working"],
    ["started", "running", "Computer is working"],
    ["running", "running", "Computer is working"],
    ["paused", "paused", "Task paused"],
    ["finished", "done", "Task finished"],
    ["stopped", "canceled", "Task stopped"],
    ["failed", "error", "Task failed"],
    ["weird-status", "running", "Computer is working"],
  ])("maps task status %s to run status %s", async (taskStatus, runStatus, label) => {
    fixture.maybeSingle.long_runs = { data: runRow({ status: "queued", phase: null }) };
    fixture.taskGet = { ok: true, status: 200, body: { id: "task-1", status: taskStatus, sessionId: null, steps: [] } };
    const res = await handleLongRun({ action: "status", token: "t", run_id: "run-1" });
    expect(res.status).toBe(200);
    const update = fixture.updates.find((u) => u.table === "long_runs");
    expect((update!.patch as Record<string, unknown>).status).toBe(runStatus);
    const event = fixture.inserts.find((i) => i.table === "long_run_events" && (i.row as Record<string, unknown>).title === label);
    if (runStatus !== "queued") expect(event).toBeDefined();
    if (runStatus === "done") {
      expect((update!.patch as Record<string, unknown>).phase).toBe("finished");
      expect((update!.patch as Record<string, unknown>).result).toEqual({ output: null });
    }
    if (runStatus === "error") {
      expect((update!.patch as Record<string, unknown>).error).toBe("Task failed");
    }
    fixture.updates = [];
    fixture.inserts = [];
  });
  it("records the task error message on failure", async () => {
    fixture.maybeSingle.long_runs = { data: runRow({ status: "running" }) };
    fixture.taskGet = { ok: true, status: 200, body: { id: "task-1", status: "failed", error: "browser crashed", sessionId: null, steps: [] } };
    await handleLongRun({ action: "status", token: "t", run_id: "run-1" });
    const update = fixture.updates.find((u) => u.table === "long_runs");
    expect((update!.patch as Record<string, unknown>).error).toBe("browser crashed");
  });
  it("mirrors fresh reasoning steps as thought events", async () => {
    fixture.maybeSingle.long_runs = { data: runRow({ status: "running" }) };
    fixture.eventCount = 1;
    fixture.taskGet = {
      ok: true,
      status: 200,
      body: {
        id: "task-1",
        status: "running",
        sessionId: null,
        steps: [
          { number: 1, nextGoal: "Open the site", memory: "mem1", url: "https://x.com" },
          { number: 2, evaluationPreviousGoal: "Checked prices" },
          { number: 3 },
        ],
      },
    };
    await handleLongRun({ action: "status", token: "t", run_id: "run-1" });
    const thoughtInsert = fixture.inserts.find(
      (i) => i.table === "long_run_events" && Array.isArray(i.row),
    );
    // One step was already mirrored (count 1), so only steps 2 and 3 are new.
    expect(thoughtInsert).toBeDefined();
    const thoughts = thoughtInsert!.row as Array<Record<string, unknown>>;
    expect(thoughts).toHaveLength(2);
    expect(thoughts[0].type).toBe("thought");
    expect(thoughts[0].title).toBe("Checked prices");
    expect(thoughts[1].title).toBe("Working");
  });
  it("keeps the previous live url when the session fetch fails", async () => {
    fixture.maybeSingle.long_runs = { data: runRow({ status: "running", live_view_url: "https://old.example" }) };
    fixture.sessionGet = { ok: false, status: 500, body: {} };
    const res = await handleLongRun({ action: "status", token: "t", run_id: "run-1" });
    expect(res.status).toBe(200);
    const update = fixture.updates.find((u) => u.table === "long_runs");
    expect((update!.patch as Record<string, unknown>).live_view_url).toBe("https://old.example");
  });
});

describe("handleLongRun — stop", () => {
  it("returns 404 for an unknown run", async () => {
    fixture.maybeSingle.long_runs = { data: null };
    expect(await handleLongRun({ action: "stop", token: "t", run_id: "nope" })).toEqual({ status: 404, body: { error: "Unknown run" } });
  });
  it("stops the provider task and marks the run canceled", async () => {
    const res = await handleLongRun({ action: "stop", token: "t", run_id: "run-1" });
    expect(res.status).toBe(200);
    const stop = fixture.fetchCalls.find((c) => c.init.method === "PATCH");
    expect(stop!.url).toBe("https://api.browser-use.com/api/v2/tasks/task-1");
    expect(JSON.parse(stop!.init.body as string)).toEqual({ action: "stop" });
    const update = fixture.updates.find((u) => u.table === "long_runs");
    expect((update!.patch as Record<string, unknown>).status).toBe("canceled");
    const event = fixture.inserts.find((i) => i.table === "long_run_events");
    expect((event!.row as Record<string, unknown>).title).toBe("Task stopped by user");
  });
  it("still marks the run canceled when the provider stop fails", async () => {
    fixture.stopOk = false;
    const res = await handleLongRun({ action: "stop", token: "t", run_id: "run-1" });
    expect(res.status).toBe(200);
    expect((res.body as { ok: boolean }).ok).toBe(true);
  });
  it("does not call the provider when there is no external run id", async () => {
    fixture.maybeSingle.long_runs = { data: runRow({ external_run_id: null }) };
    await handleLongRun({ action: "stop", token: "t", run_id: "run-1" });
    expect(fixture.fetchCalls).toHaveLength(0);
  });
});
