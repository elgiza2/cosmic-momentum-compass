import { describe, expect, it, vi, beforeEach } from "vitest";
import { handlersOf, post } from "../testHelpers";

const { mockSecret, mockRunJob } = vi.hoisted(() => ({
  mockSecret: vi.fn(),
  mockRunJob: vi.fn(),
}));
vi.mock("@/lib/ceyo/runtimeCredentials.server", () => ({ schedulerSecret: mockSecret }));
vi.mock("@/lib/ceyo/backgroundJobs.server", () => ({ runJob: mockRunJob }));

import { Route } from "./ceyo-jobs";

const call = (body: unknown, auth?: string) =>
  post(Route, body, {
    url: "https://x/api/public/ceyo-jobs",
    headers: auth ? { authorization: auth } : {},
  });

describe("POST /api/public/ceyo-jobs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSecret.mockResolvedValue("cron-secret-123");
  });

  it("returns 401 without the bearer secret", async () => {
    const res = await call({ jobId: "job-1" }, "Bearer wrong");
    expect(res.status).toBe(401);
    expect(await res.text()).toBe("Unauthorized");
    expect(mockRunJob).not.toHaveBeenCalled();
  });

  it("returns 401 when no authorization header is sent", async () => {
    const res = await call({ jobId: "job-1" });
    expect(res.status).toBe(401);
    expect(mockRunJob).not.toHaveBeenCalled();
  });

  it("returns 401 when no scheduler secret is configured", async () => {
    mockSecret.mockResolvedValue(null);
    const res = await call({ jobId: "job-1" }, "Bearer anything");
    expect(res.status).toBe(401);
    expect(mockRunJob).not.toHaveBeenCalled();
  });

  it("returns 401 when reading the secret fails", async () => {
    mockSecret.mockRejectedValue(new Error("vault down"));
    const res = await call({ jobId: "job-1" }, "Bearer x");
    expect(res.status).toBe(401);
  });

  it("runs the job and returns its status", async () => {
    mockRunJob.mockResolvedValue("completed");
    const res = await call({ jobId: "job-42" }, "Bearer cron-secret-123");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "completed" });
    expect(mockRunJob).toHaveBeenCalledWith("job-42", "https://x");
  });

  it("passes an empty job id when the body has none", async () => {
    mockRunJob.mockResolvedValue("not_found");
    const res = await call({}, "Bearer cron-secret-123");
    expect(res.status).toBe(200);
    expect(mockRunJob).toHaveBeenCalledWith("", "https://x");
    expect(await res.json()).toEqual({ status: "not_found" });
  });

  it("passes an empty job id for a malformed body", async () => {
    mockRunJob.mockResolvedValue("not_found");
    const res = await post(Route, "not json{", {
      url: "https://x/api/public/ceyo-jobs",
      headers: { authorization: "Bearer cron-secret-123" },
    });
    expect(res.status).toBe(200);
    expect(mockRunJob).toHaveBeenCalledWith("", "https://x");
  });

  it("returns 500 with the error message when the job run throws", async () => {
    mockRunJob.mockRejectedValue(new Error("job crashed badly"));
    const res = await call({ jobId: "job-9" }, "Bearer cron-secret-123");
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "job crashed badly" });
  });

  it("requires an exact Bearer match — a prefix of the secret is not enough", async () => {
    const res = await call({ jobId: "job-1" }, "Bearer cron-secret-12");
    expect(res.status).toBe(401);
  });
});
