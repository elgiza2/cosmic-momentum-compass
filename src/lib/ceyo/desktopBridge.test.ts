import { describe, expect, it } from "vitest";
import { PERMISSION_CATEGORIES, PERMISSION_DEFAULTS, desktopBridge, nextPermission } from "./desktopBridge";

describe("desktop bridge", () => {
  it("no bridge in a normal browser", () => expect(desktopBridge()).toBeNull());
  it("defaults: read allow, control/shell ask", () => {
    expect(PERMISSION_DEFAULTS["computer.read"]).toBe("allow");
    expect(PERMISSION_DEFAULTS["web.read"]).toBe("allow");
    expect(PERMISSION_DEFAULTS["computer.write"]).toBe("ask");
    expect(PERMISSION_DEFAULTS["computer.shell"]).toBe("ask");
    expect(PERMISSION_DEFAULTS["web.write"]).toBe("ask");
    expect(PERMISSION_CATEGORIES).toHaveLength(5);
  });
  it("tap cycles allow→ask→deny→allow", () => {
    expect(nextPermission("allow")).toBe("ask");
    expect(nextPermission("ask")).toBe("deny");
    expect(nextPermission("deny")).toBe("allow");
  });
});
