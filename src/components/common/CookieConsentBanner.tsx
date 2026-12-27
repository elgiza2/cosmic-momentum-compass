/**
 * Cookie consent banner: shown once, until the visitor accepts or rejects
 * optional analytics/advertising tracking. Nothing optional loads before
 * an accept (see src/lib/analytics/consent.ts and the gated loader in
 * src/routes/__root.tsx). Essential sign-in storage is not affected.
 *
 * Client-only by design: renders nothing until mounted, so SSR HTML and
 * hydration stay identical. Hidden inside the Android app WebView, where
 * the web tracking pixels do not run.
 */
import { useEffect, useRef, useState } from "react";
import { recordCookieChoice, storedCookieChoice } from "@/lib/analytics/consent";

const COPY = {
  en: {
    label: "Cookie consent",
    text: "We use essential storage to keep you signed in. Optional analytics and advertising cookies load only if you accept.",
    learn: "Cookies & Local Storage",
    accept: "Accept",
    reject: "Reject",
  },
  ar: {
    label: "الموافقة على الكوكيز",
    text: "بنستخدم تخزين أساسي عشان تفضل مسجل دخولك. كوكيز التحليلات والإعلانات الاختيارية مش بتتحمل غير لو وافقت.",
    learn: "الكوكيز والتخزين المحلي",
    accept: "موافق",
    reject: "رفض",
  },
} as const;

function isArabicPage(): boolean {
  try {
    return (
      document.documentElement.lang.toLowerCase().startsWith("ar") ||
      /^\/(ar)(\/|$)/.test(location.pathname)
    );
  } catch {
    return false;
  }
}

export default function CookieConsentBanner() {
  const [visible, setVisible] = useState(false);
  const [arabic, setArabic] = useState(false);
  const bannerRef = useRef<HTMLDivElement>(null);

  // Reserve scroll space equal to the banner height so fixed-bottom
  // content (e.g. the auth Continue button) can always scroll clear
  // of it instead of being covered on phones.
  useEffect(() => {
    if (!visible) return;
    const el = bannerRef.current;
    if (!el) return;
    const prev = document.body.style.paddingBottom;
    const apply = () => { document.body.style.paddingBottom = `${el.offsetHeight + 32}px`; };
    apply();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(apply) : null;
    ro?.observe(el);
    return () => { ro?.disconnect(); document.body.style.paddingBottom = prev; };
  }, [visible]);

  useEffect(() => {
    try {
      if ("MegsyAndroid" in window) return;
    } catch {
      /* ignore */
    }
    const open = () => { setArabic(isArabicPage()); setVisible(true); };
    window.addEventListener("ceyo:open-cookie-settings", open);
    if (storedCookieChoice() === null) open();
    return () => window.removeEventListener("ceyo:open-cookie-settings", open);
  }, []);

  if (!visible) return null;
  const copy = arabic ? COPY.ar : COPY.en;

  const choose = (accepted: boolean) => {
    const wasAccepted = storedCookieChoice() === "accepted";
    recordCookieChoice(accepted);
    setVisible(false);
    // Already-loaded optional scripts cannot be unloaded in place; reload
    // so a rejection after an earlier accept actually stops them.
    if (!accepted && wasAccepted) window.location.reload();
  };

  return (
    <>
    <style>{".ceyo-cookie-banner :is(a,button):focus-visible{outline:2px solid #f5f5f4;outline-offset:3px}"}</style>
    <div
      ref={bannerRef}
      role="region" className="ceyo-cookie-banner"
      aria-label={copy.label}
      dir={arabic ? "rtl" : "ltr"}
      data-no-translate
      style={{
        position: "fixed",
        insetInline: 16,
        bottom: "calc(16px + env(safe-area-inset-bottom, 0px))",
        zIndex: 2147483000,
        maxWidth: 560,
        marginInline: "auto",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 12,
        padding: "14px 16px",
        borderRadius: 16,
        background: "rgba(18,18,20,.96)",
        color: "#f5f5f4",
        border: "1px solid rgba(255,255,255,.16)",
        boxShadow: "0 18px 50px rgba(0,0,0,.45)",
        font: "14px/1.5 system-ui, -apple-system, 'Segoe UI', sans-serif",
      }}
    >
      <p style={{ margin: 0, flex: "1 1 260px" }}>
        {copy.text}{" "}
        <a href="/cookies" style={{ color: "inherit", textDecoration: "underline" }}>
          {copy.learn}
        </a>
      </p>
      <div style={{ display: "flex", gap: 8 }}>
        <button
          type="button"
          onClick={() => choose(false)}
          style={{
            padding: "9px 18px",
            borderRadius: 999,
            border: "1px solid rgba(255,255,255,.35)",
            background: "transparent",
            color: "inherit",
            font: "inherit",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          {copy.reject}
        </button>
        <button
          type="button"
          onClick={() => choose(true)}
          style={{
            padding: "9px 18px",
            borderRadius: 999,
            border: "1px solid #f5f5f4",
            background: "#f5f5f4",
            color: "#121214",
            font: "inherit",
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          {copy.accept}
        </button>
      </div>
    </div>
    </>
  );
}
