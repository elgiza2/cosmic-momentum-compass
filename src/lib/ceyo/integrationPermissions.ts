/** Per-app integration permissions (Connectors page, Dec 12 2026).
 * Stored server-side in auth app_metadata.integration_permissions:
 * { [slug]: { read, write, background } } each "allow" | "ask" | "deny".
 * Defaults preserve prior behavior: reads run directly, writes ask for
 * approval, background sync allowed. Legacy auto_approve_apps = write allow. */
export type PermissionMode = "allow" | "ask" | "deny";
export interface AppPermissions { read: PermissionMode; write: PermissionMode; background: PermissionMode }
export type IntegrationPermissions = Record<string, Partial<AppPermissions>>;

export function resolvePermissions(
  all: IntegrationPermissions | null | undefined,
  slug: string,
  autoApproveApps?: unknown,
): AppPermissions {
  const entry = all && typeof all === "object" ? all[slug] : undefined;
  const legacyAllow = Array.isArray(autoApproveApps) && autoApproveApps.includes(slug);
  const pick = (value: unknown, fallback: PermissionMode): PermissionMode =>
    value === "allow" || value === "ask" || value === "deny" ? value : fallback;
  return {
    read: pick(entry?.read, "allow"),
    write: pick(entry?.write, legacyAllow ? "allow" : "ask"),
    background: pick(entry?.background, "allow"),
  };
}

/** True when the user denied this class of action outright: no execution,
 *  no approval card. */
export function actionDenied(perms: AppPermissions, readOnly: boolean): boolean {
  return (readOnly ? perms.read : perms.write) === "deny";
}

/** True when the action may run without an approval card. */
export function actionAllowed(perms: AppPermissions, readOnly: boolean): boolean {
  return (readOnly ? perms.read : perms.write) === "allow";
}

/** Background gate (routines / background jobs, user not present): the
 *  per-app background permission was stored and shown in Connectors settings
 *  but never enforced, so "deny" still let unattended runs use the app.
 *  deny = block outright; ask = never run unattended, approval card first;
 *  allow (or interactive chat) = no extra gate beyond read/write. */
export function backgroundGate(perms: AppPermissions, isBackground: boolean): "run" | "ask" | "deny" {
  if (!isBackground || perms.background === "allow") return "run";
  return perms.background;
}
