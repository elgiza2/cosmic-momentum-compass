/**
 * Self-contained /refund page (Dec 24, 2026 root fix).
 *
 * Why this exists: /refund kept dying in production ("Something went
 * wrong", then HTTP 500) because every previous fix depended on a chain
 * that was not guaranteed to be on main together — the TanStack file
 * route, the route tree, `documents.ts` having a `refund` entry, the
 * `refund-policy.md?raw` content file, and a React component importing
 * CSS. Packages extracted over main carried some links of that chain and
 * not others, so the page threw at request time.
 *
 * This module has ZERO imports. hostRouting serves it before the app
 * router on every production/deployment host, so /refund renders even if
 * the SPA route tree, legal documents registry or app bundle are broken.
 * Keep the text in sync with src/content/refund-policy.md.
 */
export const REFUND_PAGE_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Refund Policy — Ceyo · Megsy LLC</title>
<meta name="description" content="How Ceyo refunds work with Megsy LLC: manual review by email, mistaken charges, store purchases and your statutory rights.">
<link rel="canonical" href="https://ceyo.si/refund">
<meta property="og:title" content="Refund Policy — Ceyo">
<meta property="og:description" content="How Ceyo refunds work with Megsy LLC: manual review by email, mistaken charges, store purchases and your statutory rights.">
<meta property="og:type" content="website">
<meta property="og:url" content="https://ceyo.si/refund">
<style>body{margin:0;background:#000;color:#f5f0ea;font-family:system-ui,-apple-system,sans-serif;line-height:1.65}main{max-width:760px;margin:0 auto;padding:48px 24px 72px}a{color:#ffb59d}h1{font-size:2rem;line-height:1.2}h2{margin-top:2em}nav a{margin-right:16px}</style>
</head>
<body>
<main>
<nav><a href="/">Ceyo home</a><a href="/pricing">Pricing</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/subscription-terms">Subscription terms</a></nav>
<h1>Refund Policy</h1>
<p><em>Last updated: December 24, 2026</em></p>
<p>This page explains refunds for paid Ceyo plans and credits bought from <strong>Megsy LLC</strong> (&ldquo;Megsy&rdquo;, &ldquo;we&rdquo;). It is the refund section of our <a href="/subscription-terms">Subscription Terms</a> in one place; if anything here differs from the terms shown when you paid, the terms shown when you paid and the mandatory consumer law that applies to you govern.</p>
<h2>Refunds — in plain words</h2>
<ul>
<li>There is <strong>no automatic refund and no in-app refund button</strong>. Refund requests are reviewed manually by email — sending a request does not guarantee a refund, and we do not promise a decision or payment timeline on this page.</li>
<li>To request a refund, email <a href="mailto:hello@ceyo.si">hello@ceyo.si</a> from your account email with: the purchase date, the payment provider or store you paid through, the amount and currency as shown on your receipt, and your receipt or transaction reference. That is enough for us to find the payment — never email full card numbers, security codes, wallet recovery phrases or private keys; we will never ask for them.</li>
<li>If you were charged by mistake — for example a double charge, a charge after you cancelled, or a payment that never activated your plan — tell us in that email. We will check the payment and fix it, including refunding a charge that was our error, through the original payment method where the provider allows it.</li>
<li>If you bought through Google Play or another store/provider, that store&rsquo;s refund process and rules apply to that purchase; we cannot refund a store charge directly, but email us and we will tell you exactly where to request it.</li>
<li>For other refund or withdrawal requests, the purchase terms shown when you paid and the mandatory consumer law that applies to you govern the outcome. This page does not create a blanket &ldquo;no refunds&rdquo; rule and does not shorten any statutory rights you have.</li>
</ul>
<h2>Cancelling is separate from a refund</h2>
<p>Cancelling stops the next renewal; the period you already paid for keeps working until it ends. How to cancel for web, Google Play and manual/crypto payments is explained in the <a href="/subscription-terms">Subscription Terms</a>.</p>
<h2>Contact</h2>
<p>Billing and refund questions: Megsy LLC — <a href="mailto:hello@ceyo.si">hello@ceyo.si</a></p>
</main>
</body>
</html>`;

export function refundPageResponse(pathname: string, search: string): Response | null {
  if (pathname === "/refund-policy" || pathname === "/refund-policy/")
    return Response.redirect(`https://ceyo.si/refund${search}`, 301);
  if (pathname !== "/refund" && pathname !== "/refund/") return null;
  return new Response(REFUND_PAGE_HTML, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}
