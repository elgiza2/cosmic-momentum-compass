import { describe, expect, it } from "vitest";
import {
  isDangerousDesktopCommand, newDeviceToken, newPairingCode, pairRateLimited, sha256Hex,
} from "./desktop.server";

describe("desktop pairing helpers", () => {
  it("pairing code is 6 digits", () => {
    for (let i = 0; i < 50; i++) expect(newPairingCode()).toMatch(/^[1-9]\d{5}$/);
  });
  it("device token is prefixed and unique", () => {
    expect(newDeviceToken()).toMatch(/^ceyo_desk_[0-9a-f]{64}$/);
    expect(newDeviceToken()).not.toBe(newDeviceToken());
  });
  it("hash is stable sha256 hex", async () => {
    expect(await sha256Hex("123456")).toBe(
      "8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92");
  });
  it("dangerous commands need approval, safe ones do not", () => {
    for (const c of ["shell", "keyboard_type", "mouse_click", "open_app", "files_read", "web_open", "web_click", "web_type", "web_navigate"])
      expect(isDangerousDesktopCommand(c)).toBe(true);
    for (const c of ["ping", "system_info", "screenshot", "files_list", "mouse_move", "web_read", "web_list_tabs", "web_screenshot"])
      expect(isDangerousDesktopCommand(c)).toBe(false);
  });
  it("pair attempts rate-limit after 10", () => {
    const key = `test-${Math.random()}`;
    for (let i = 0; i < 10; i++) expect(pairRateLimited(key)).toBe(false);
    expect(pairRateLimited(key)).toBe(true);
  });
});
