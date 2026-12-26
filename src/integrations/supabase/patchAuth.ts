/** @doc Globally wraps supabase.auth.getUser/getSession with a retry to swallow transient "Failed to fetch" blips. */
import { supabase } from "./client";

const TRANSIENT_RE = /failed to fetch|networkerror|load failed|fetch failed|network request failed/i;

function withRetry<T>(fn: () => Promise<T>, attempts = 3, delayMs = 250): Promise<T> {
  return (async () => {
    let lastErr: unknown;
    for (let i = 0; i < attempts; i++) {
      try {
        return await fn();
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err);
        if (!TRANSIENT_RE.test(msg)) throw err;
        if (i < attempts - 1) await new Promise((r) => setTimeout(r, delayMs * (i + 1)));
      }
    }
    throw lastErr;
  })();
}

let patched = false;
export function patchSupabaseAuth() {
  if (patched) return;
  patched = true;
  const auth = supabase.auth as unknown as {
    getUser: (...a: unknown[]) => Promise<unknown>;
    getSession: (...a: unknown[]) => Promise<unknown>;
  };
  const origGetUser = auth.getUser.bind(auth);
  const origGetSession = auth.getSession.bind(auth);

  // A failed read is NOT "signed out": returning error:null made every
  // caller (authStore restore, PreviewShell requireUser) treat a network
  // blip as a dead session and bounce a signed-in user to signup.
  // Surface the real error so callers can tell failure from sign-out.
  const asError = (err: unknown) => (err instanceof Error ? err : new Error(String(err)));
  auth.getUser = ((...args: unknown[]) =>
    withRetry(() => origGetUser(...args)).catch((err) => ({
      data: { user: null },
      error: asError(err),
    }))) as typeof auth.getUser;

  auth.getSession = ((...args: unknown[]) =>
    withRetry(() => origGetSession(...args)).catch((err) => ({
      data: { session: null },
      error: asError(err),
    }))) as typeof auth.getSession;
}
