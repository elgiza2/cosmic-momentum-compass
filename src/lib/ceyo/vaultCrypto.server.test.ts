import { afterEach, describe, expect, it, vi } from "vitest";
import {
  decryptVaultSecret,
  encryptVaultSecret,
  isVaultEncryptionConfigured,
  maskSecret,
} from "./vaultCrypto.server";

// Test-only key material generated in-process; never a real secret.
const KEY = Buffer.alloc(32, 7).toString("base64");
const OTHER_KEY = Buffer.alloc(32, 9).toString("base64");

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("vaultCrypto", () => {
  it("round-trips v2 with AAD context and never embeds plaintext", async () => {
    vi.stubEnv("CEYO_VAULT_KEY", KEY);
    const cipher = await encryptVaultSecret("sk-test-value-1234", "user-1:item-1");
    expect(cipher).toMatch(/^v2:/);
    expect(cipher).not.toContain("sk-test-value");
    await expect(decryptVaultSecret(cipher as string, "user-1:item-1")).resolves.toBe(
      "sk-test-value-1234",
    );
  });

  it("refuses decrypt with wrong or missing context (row-copy attack)", async () => {
    vi.stubEnv("CEYO_VAULT_KEY", KEY);
    const cipher = (await encryptVaultSecret("pw", "user-1:item-1")) as string;
    await expect(decryptVaultSecret(cipher, "user-2:item-1")).resolves.toBeNull();
    await expect(decryptVaultSecret(cipher)).resolves.toBeNull();
  });

  it("still decrypts legacy v1 (no context) for secureLogin rows", async () => {
    vi.stubEnv("CEYO_VAULT_KEY", KEY);
    const cipher = (await encryptVaultSecret("legacy-pw")) as string;
    expect(cipher).toMatch(/^v1:/);
    await expect(decryptVaultSecret(cipher)).resolves.toBe("legacy-pw");
  });

  it("fails closed when key is missing or malformed", async () => {
    vi.stubEnv("CEYO_VAULT_KEY", "");
    expect(isVaultEncryptionConfigured()).toBe(false);
    await expect(encryptVaultSecret("x", "u:i")).resolves.toBeNull();
    vi.stubEnv("CEYO_VAULT_KEY", "not-base64-32-bytes");
    expect(isVaultEncryptionConfigured()).toBe(false);
    await expect(encryptVaultSecret("x", "u:i")).resolves.toBeNull();
  });

  it("decrypts with CEYO_VAULT_KEY_PREVIOUS during rotation", async () => {
    vi.stubEnv("CEYO_VAULT_KEY", OTHER_KEY);
    const cipher = (await encryptVaultSecret("rotated", "u:i")) as string;
    vi.stubEnv("CEYO_VAULT_KEY", KEY);
    vi.stubEnv("CEYO_VAULT_KEY_PREVIOUS", OTHER_KEY);
    await expect(decryptVaultSecret(cipher, "u:i")).resolves.toBe("rotated");
  });

  it("rejects tampered ciphertext", async () => {
    vi.stubEnv("CEYO_VAULT_KEY", KEY);
    const cipher = (await encryptVaultSecret("pw", "u:i")) as string;
    const parts = cipher.split(":");
    parts[3] = Buffer.from("tampered!!").toString("base64");
    await expect(decryptVaultSecret(parts.join(":"), "u:i")).resolves.toBeNull();
  });

  it("masks to last4 only", () => {
    expect(maskSecret("test-value-1234")).toBe("••••1234");
    expect(maskSecret("ab")).toBe("••••");
  });
});
