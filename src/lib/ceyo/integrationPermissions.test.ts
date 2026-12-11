import { describe, expect, it } from "vitest";
import { actionAllowed, resolvePermissions } from "./integrationPermissions";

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
  it("actionAllowed maps read/write classes", () => {
    const perms = { read: "allow" as const, write: "ask" as const, background: "allow" as const };
    expect(actionAllowed(perms, true)).toBe(true);
    expect(actionAllowed(perms, false)).toBe(false);
  });
});
