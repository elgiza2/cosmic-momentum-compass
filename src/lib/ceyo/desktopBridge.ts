/** Bridge exposed by Ceyo Desktop (Electron preload) to the Ceyo site only.
 *  In a normal browser this is undefined and the page falls back to pairing codes. */
export type PermissionValue = "allow" | "ask" | "deny";
export const PERMISSION_CATEGORIES = [
  { id: "computer.read", en: "Computer — read", ar: "الكمبيوتر — قراءة", subEn: "Screenshot, system info, list files", subAr: "سكرين شوت، معلومات الجهاز، عرض الملفات" },
  { id: "computer.write", en: "Computer — control", ar: "الكمبيوتر — تحكم", subEn: "Open apps, mouse, keyboard, read files", subAr: "فتح برامج، ماوس، كيبورد، قراءة ملفات" },
  { id: "computer.shell", en: "Computer — commands", ar: "الكمبيوتر — أوامر", subEn: "Run shell commands", subAr: "تشغيل أوامر Shell" },
  { id: "web.read", en: "Web — read", ar: "الويب — قراءة", subEn: "Read pages and tabs in the app browser", subAr: "قراءة الصفحات والتابات في متصفح البرنامج" },
  { id: "web.write", en: "Web — control", ar: "الويب — تحكم", subEn: "Open sites, click and type (per site below)", subAr: "فتح مواقع وضغط وكتابة (لكل موقع تحت)" },
] as const;
export const PERMISSION_DEFAULTS: Record<string, PermissionValue> = {
  "computer.read": "allow", "computer.write": "ask", "computer.shell": "ask",
  "web.read": "allow", "web.write": "ask",
};
export const nextPermission = (v: PermissionValue): PermissionValue =>
  v === "allow" ? "ask" : v === "ask" ? "deny" : "allow";

export interface DesktopStatus { isDesktop: true; version: string; paired: boolean; deviceName: string; platform: string; siteUrl: string; autoStart: boolean }
export interface DesktopPermissions { defaults: Record<string, PermissionValue>; categories: Record<string, PermissionValue>; sites: Record<string, Record<string, PermissionValue>> }
export interface CeyoDesktopBridge {
  isDesktop: true;
  status(): Promise<DesktopStatus>;
  pair(code: string): Promise<{ paired: boolean; deviceId: string; name: string }>;
  unpair(): Promise<{ paired: boolean }>;
  permissions(): Promise<DesktopPermissions>;
  setPermission(category: string, value: PermissionValue, origin?: string | null): Promise<{ ok: boolean }>;
  setAutoStart(on: boolean): Promise<{ autoStart: boolean }>;
  openWebTab(url: string): Promise<{ tab_id: string }>;
}
export function desktopBridge(): CeyoDesktopBridge | null {
  if (typeof window === "undefined") return null;
  const b = (window as unknown as { ceyoDesktop?: CeyoDesktopBridge }).ceyoDesktop;
  return b?.isDesktop ? b : null;
}
