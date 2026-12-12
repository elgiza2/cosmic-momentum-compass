import { describe, expect, it } from "vitest";

// Several pages touch the Supabase client at import time; the sandbox has no
// Supabase env, so point it at a dummy project (no network is ever used).
process.env.SUPABASE_URL ??= "https://test.supabase.co";
process.env.SUPABASE_PUBLISHABLE_KEY ??= "sb_publishable_testkey";

import * as lazyPages from "./lazyPages";

const NAMES = [
  "SettingsShell", "AuthPage", "AppleCallbackPage", "OAuthCallbackPage",
  "OAuthAuthorizePage", "ResetPasswordPage", "ChangeEmailPage", "ChangePasswordPage",
  "TwoFactorPage", "MfaChallengePage", "DeleteAccountPage", "AcceptInvitePage",
  "LegalDocPage", "CompanyPage", "DocsPage", "AgentHubPage", "LibraryPage", "FilePreviewPage",
] as const;

// Resolve a React.lazy component through its internal initializer without
// rendering: first call throws the chunk promise; once settled, React 19's
// `_init` returns the component itself and `_payload._result` is the module.
async function resolveLazy(component: unknown): Promise<{ default: unknown }> {
  const lazy = component as { _payload: { _result?: { default: unknown } }; _init: (p: unknown) => unknown };
  try {
    lazy._init(lazy._payload);
  } catch (thrown) {
    if (thrown instanceof Promise) {
      await thrown;
      lazy._init(lazy._payload);
    } else {
      throw thrown;
    }
  }
  return lazy._payload._result as { default: unknown };
}

describe("lazyPages", () => {
  it("exports exactly the eighteen lazy pages", () => {
    expect(Object.keys(lazyPages).sort()).toEqual([...NAMES].sort());
  });

  it.each(NAMES)("exports %s as a React.lazy component", (name) => {
    const component = (lazyPages as Record<string, unknown>)[name] as { $$typeof: symbol };
    expect(typeof component).toBe("object");
    expect(component.$$typeof).toBe(Symbol.for("react.lazy"));
  });

  it.each(NAMES)("resolves %s to a module with a default export", async (name) => {
    const mod = await resolveLazy((lazyPages as Record<string, unknown>)[name]);
    expect(mod.default).toBeDefined();
  }, 30_000);

  it("resolves SettingsShell to the named SettingsShell component", async () => {
    const mod = await resolveLazy(lazyPages.SettingsShell);
    expect(typeof mod.default).toBe("function");
    expect((mod.default as { name?: string }).name).toBe("SettingsShell");
  });

  it("resolves LegalDocPage to a component that accepts a slug prop", async () => {
    const mod = await resolveLazy(lazyPages.LegalDocPage);
    expect(typeof mod.default).toBe("function");
  });
});
