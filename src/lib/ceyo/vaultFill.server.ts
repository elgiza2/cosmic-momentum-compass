import { PERMANENT_PASSWORD_TITLE, normalizeSite, registrableDomain, strictDomainMatches } from "./secureLogin";

/**
 * Server-side vault fill, bound to the browser page's ACTUAL origin.
 *
 * The model supplies only a selector and which field; its `site` label is
 * never trusted. Before anything is decrypted, the current page URL is
 * read from the browser itself and the saved login is chosen by strict
 * registrable-domain match against that hostname. The fill then carries
 * an expected_host binding that directBrowser re-checks in the same page
 * evaluation as the fill, so a redirect between check and fill cannot
 * move the secret to another site.
 *
 * The standing ("permanent") password belongs to no site, so it cannot be
 * domain-bound: it is only filled after the user's explicit confirmation
 * for the exact hostname it will be typed on (approval card, every fill —
 * "Always allow" for a host must not silently become standing-password
 * consent). The approved fill re-checks the exact hostname.
 */
export type VaultField = "username" | "password" | "permanent_password";

export type VaultBrowser = {
  run: (raw: unknown, opts?: { approved?: boolean; vaultFill?: boolean; exactHost?: boolean }) => Promise<string>;
};

export type VaultFillOutcome =
  | { filled: true; field: VaultField; host: string }
  | { filled: false; needsConfirmation: { host: string; selector: string } };

type VaultRow = { id?: string; title: string; detail: string | null; secret_ciphertext: string | null };

/** Pick the saved login for the page's actual hostname: exact hostname
 *  first, then same registrable domain. Loose/slug matches never qualify. */
export function pickVaultRow(rows: VaultRow[], pageHost: string): VaultRow | null {
  const candidates = rows.filter((r) => r.title !== PERMANENT_PASSWORD_TITLE && strictDomainMatches(pageHost, r.title));
  if (!candidates.length) return null;
  return candidates.find((r) => normalizeSite(r.title) === pageHost) ?? candidates[0];
}

async function actualPageHost(browser: VaultBrowser): Promise<string> {
  const out = await browser.run({ action: "inspect_url" });
  let url = "";
  try { url = String(JSON.parse(out)?.url ?? ""); } catch { /* handled below */ }
  let host = "";
  try { host = new URL(url).hostname.toLowerCase().replace(/\.$/, ""); } catch { /* handled below */ }
  if (!host || !registrableDomain(host)) {
    throw new Error("fill_vault refused: the browser is not on a public website page yet. Navigate to the sign-in page first, then fill_vault.");
  }
  return host;
}

export async function fillVaultField(input: {
  userId: string;
  browser: VaultBrowser;
  selector: string;
  field: VaultField;
  /** Standing password only: the exact hostname the user confirmed. */
  confirmedHost?: string;
}): Promise<VaultFillOutcome> {
  const host = await actualPageHost(input.browser);
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const { data: rows } = await (db as any).from("vault_items")
    .select("id,title,detail,secret_ciphertext").eq("user_id", input.userId).eq("kind", "login").limit(100);
  const all = (rows || []) as VaultRow[];

  if (input.field === "permanent_password") {
    const row = all.find((r) => r.title === PERMANENT_PASSWORD_TITLE);
    if (!row?.secret_ciphertext) {
      throw new Error("No permanent password saved yet. Call request_secure_login with mode permanent_password to open the secure box.");
    }
    if (!input.confirmedHost) {
      return { filled: false, needsConfirmation: { host, selector: input.selector } };
    }
    if (input.confirmedHost.toLowerCase() !== host) {
      throw new Error(`fill_vault refused: the page is now on ${host}, not the confirmed site ${input.confirmedHost}. Nothing was filled.`);
    }
    const { decryptVaultSecret } = await import("./vaultCrypto.server");
    // v2 rows are AAD-bound to user:item; legacy v1 rows decrypt unbound.
    const value = (row.id ? await decryptVaultSecret(String(row.secret_ciphertext), `${input.userId}:${row.id}`) : null)
      ?? (await decryptVaultSecret(String(row.secret_ciphertext)));
    if (!value) throw new Error("Saved login could not be decrypted. Report this honestly and open the secure account box to re-save it.");
    await input.browser.run(
      { action: "fill", selector: input.selector, value, expected_host: host },
      { vaultFill: true, exactHost: true },
    );
    return { filled: true, field: input.field, host };
  }

  const row = pickVaultRow(all, host);
  if (!row?.secret_ciphertext) {
    throw new Error(`No saved vault login for ${host} (the site the browser is actually on). Call request_secure_login to open the secure account box.`);
  }
  let value: string;
  if (input.field === "username") {
    value = String(row.detail || "");
  } else {
    const { decryptVaultSecret } = await import("./vaultCrypto.server");
    value = ((row.id ? await decryptVaultSecret(String(row.secret_ciphertext), `${input.userId}:${row.id}`) : null)
      ?? (await decryptVaultSecret(String(row.secret_ciphertext)))) ?? "";
  }
  if (!value) throw new Error("Saved login could not be decrypted. Report this honestly and open the secure account box to re-save it.");
  await input.browser.run(
    { action: "fill", selector: input.selector, value, expected_host: host },
    { vaultFill: true },
  );
  return { filled: true, field: input.field, host };
}
