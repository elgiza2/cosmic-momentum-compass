import { describe, expect, it } from "vitest";
import { actionAllowed, actionDenied, backgroundGate, resolvePermissions } from "./integrationPermissions";

describe("integrationPermissions", () => {
  it("defaults: read allow, write ask, background allow", () => {
    expect(resolvePermissions(null, "gmail")).toEqual({ read: "allow", write: "ask", background: "allow" });
  });
  it("legacy auto_approve_apps means write allow", () => {
    expect(resolvePermissions({}, "gmail", ["gmail"]).write).toBe("allow");
    expect(resolvePermissions({}, "slack", ["gmail"]).write).toBe("ask");
  });
  it("stored choice wins over legacy and defaults", () => {
    const all = { gmail: { read: "ask" as const, write: "ask" as const } };
    expect(resolvePermissions(all, "gmail", ["gmail"])).toEqual({ read: "ask", write: "ask", background: "allow" });
  });
  it("deny is stored, resolved and blocks the class", () => {
    const all = { gmail: { read: "deny" as const, write: "deny" as const } };
    const perms = resolvePermissions(all, "gmail", ["gmail"]);
    expect(perms.read).toBe("deny");
    expect(perms.write).toBe("deny");
    expect(actionDenied(perms, true)).toBe(true);
    expect(actionDenied(perms, false)).toBe(true);
    expect(actionAllowed(perms, true)).toBe(false);
  });
  it("background permission gates unattended runs only", () => {
    const base = { read: "allow" as const, write: "allow" as const };
    expect(backgroundGate({ ...base, background: "deny" }, true)).toBe("deny");
    expect(backgroundGate({ ...base, background: "ask" }, true)).toBe("ask");
    expect(backgroundGate({ ...base, background: "allow" }, true)).toBe("run");
    expect(backgroundGate({ ...base, background: "deny" }, false)).toBe("run");
  });
  it("actionAllowed maps read/write classes", () => {
    const perms = { read: "allow" as const, write: "ask" as const, background: "allow" as const };
    expect(actionAllowed(perms, true)).toBe(true);
    expect(actionAllowed(perms, false)).toBe(false);
  });
});
