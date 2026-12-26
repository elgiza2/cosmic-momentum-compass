import { useEffect, useMemo, useRef, useState } from "react";
import { buildLandingHtml } from "./buildLanding";
import { detectLandingLang, type LandingLang } from "./landingContent";
import { webAppUrl } from "@/config/domains";
import { marketerCodeForHost, cleanRefCode } from "@/lib/referrals/rules";
import { attributionQueryString } from "@/lib/analytics/attribution";

const LANG_KEY = "ceyo-landing-lang";

// In the isolated srcdoc frame a plain link would navigate the frame itself,
// and target="_top" is blocked by the Lovable preview sandbox. Route Ceyo's
// own links (same origin AND the web/app subdomains — Start points at
// web.ceyo.si, a different origin from ceyo.si, so a same-origin-only check
// let the frame navigate itself into the app's frame-ancestors block:
// "This content is blocked") to the top frame instead. In-page anchors
// (#...), external links, new-tab/modifier clicks keep default behaviour.
export const TOP_LINK_SCRIPT = `<script>
document.addEventListener("click", function (e) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  var a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
  if (!a || a.hasAttribute("download")) return;
  var target = a.getAttribute("target");
  if (target && target !== "_self" && target !== "_top") return;
  var raw = a.getAttribute("href") || "";
  if (!raw || raw.charAt(0) === "#") return;
  var u;
  try { u = new URL(a.href); } catch (err) { return; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return;
  var host = u.hostname.toLowerCase();
  var own = host === "ceyo.si" || host.endsWith(".ceyo.si") || host === "ceyo.app" || host.endsWith(".ceyo.app");
  if (!own) {
    try { own = u.origin === window.top.location.origin; } catch (err) { own = false; }
  }
  if (!own) return;
  e.preventDefault();
  try { window.top.location.href = u.href; } catch (err) { location.href = u.href; }
});
</script>`;

/** App link for the client-rendered landing: same attribution echo as the
 *  server landing (serveLanding.server.ts) so UTM/fbclid/ref survive
 *  ceyo.si → web.ceyo.si instead of being dropped by the Start button. */
export function landingAppLink(host: string, origin: string, search: string, path: string): string {
  const ref = marketerCodeForHost(host) ? null : cleanRefCode(new URLSearchParams(search).get("ref"));
  let p = ref ? `${path}${path.includes("?") ? "&" : "?"}ref=${ref}` : path;
  const attributionQs = attributionQueryString(search);
  if (attributionQs) p = `${p}${p.includes("?") ? "&" : "?"}${attributionQs}`;
  return webAppUrl(host, origin, p);
}

/** Main landing page. Rendered inside an isolated frame so the app's dark theme never touches it. */
export default function CeyoLanding() {
  const frame = useRef<HTMLIFrameElement>(null);
  const [lang, setLang] = useState<LandingLang>(() =>
    detectLandingLang(localStorage.getItem(LANG_KEY), new URLSearchParams(location.search).get("lang"), navigator.language),
  );

  const html = useMemo(() => {
    const built = buildLandingHtml({ lang, appLink: (p) => landingAppLink(location.host, location.origin, location.search, p) });
    return built.includes("</body>") ? built.replace("</body>", () => `${TOP_LINK_SCRIPT}</body>`) : built + TOP_LINK_SCRIPT;
  }, [lang]);

  useEffect(() => {
    // Count one visit per browser session on a marketer page.
    const code = marketerCodeForHost(location.host) ?? cleanRefCode(new URLSearchParams(location.search).get("ref"));
    if (!code || sessionStorage.getItem("ceyo_ref_visit")) return;
    sessionStorage.setItem("ceyo_ref_visit", "1");
    void fetch("/api/public/ref-visit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }), keepalive: true }).catch(() => undefined);
  }, []);

  useEffect(() => {
    document.title = lang === "ar" ? "Ceyo — روبوتاتك الشخصية ومجموعاتك" : "Ceyo — Your Personal Bots and Group Chats";
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      if (e.data?.type !== "ceyo-landing-language") return;
      const next: LandingLang = lang === "ar" ? "en" : "ar";
      localStorage.setItem(LANG_KEY, next);
      setLang(next);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [lang]);

  return <iframe key={lang} ref={frame} title="Ceyo" srcDoc={html} style={{ display: "block", width: "100%", height: "100dvh", border: 0 }} />;
}
