import { requestHostOrigin, canonicalOrigin } from "@/config/domains";
import { withMarketingTags } from "@/lib/analytics/marketingTags";
/** Full server-rendered HTML for /compare and /compare/<tool>, in the main landing page's look. */
import { TOOLS, FEATURE_LABELS, CEYO_FEATURES, type Tool } from "./tools";
import { CLEAN_PAGES, CEYO_PRICING_BOX, CLEAN_CTA, type CleanPage } from "./cleanPages";
import { BROWSER_MINUTE_LIMITS, EGYPT_PLAN_PRICES_EGP, PLAN_PRICES } from "@/lib/payments/plans";

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const CSS = `:root{--ink:oklch(.15 0 0);--muted:oklch(.5 0 0);--paper:oklch(1 0 0);--soft:oklch(.965 0 0);--line:oklch(.91 0 0);--on-ink:oklch(1 0 0)}*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font-family:Geist,system-ui,sans-serif;-webkit-font-smoothing:antialiased}a{color:inherit;text-decoration:none}h1,h2,h3,p{margin:0}.wrap{width:min(1080px,calc(100% - 40px));margin:0 auto}.nav{height:64px;display:flex;align-items:center;justify-content:space-between}.brand{font-size:19px;font-weight:600;display:inline-flex;align-items:center;min-height:44px}.nav nav{display:flex;gap:22px;font-size:14px;color:var(--muted)}.nav nav a{display:inline-flex;align-items:center;min-height:44px}.hero{padding:72px 0 40px}.eyebrow{font-size:13px;color:var(--muted);letter-spacing:.04em;text-transform:uppercase}h1{font-family:'Instrument Serif',serif;font-weight:400;font-size:clamp(44px,8vw,84px);line-height:1;margin:14px 0 18px}.lead{font-size:19px;line-height:1.55;color:var(--muted);max-width:680px}.btn{display:inline-flex;height:46px;align-items:center;padding:0 22px;border-radius:999px;background:var(--ink);color:var(--on-ink);font-weight:500;margin-top:26px}.btn.ghost{background:var(--soft);color:var(--ink);margin-left:8px}section{padding:44px 0;border-top:1px solid var(--line)}h2{font-family:'Instrument Serif',serif;font-weight:400;font-size:clamp(32px,5vw,48px);margin-bottom:20px}table{width:100%;border-collapse:collapse;font-size:15px}th,td{padding:14px 10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}th{font-weight:500}td.c{text-align:center;width:120px}.yes{font-weight:600}.no{color:var(--muted)}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px}.card{display:block;padding:20px;border-radius:18px;background:var(--soft)}.card h3{font-size:18px;font-weight:500;margin-bottom:6px}.card p,.two p{color:var(--muted);line-height:1.55;font-size:15px}.two{display:grid;grid-template-columns:1fr 1fr;gap:16px}.two>div{padding:24px;border-radius:20px;background:var(--soft)}.two h3{font-size:20px;font-weight:500;margin-bottom:10px}details{border-bottom:1px solid var(--line);padding:16px 0}summary{cursor:pointer;font-weight:500;font-size:17px}details p{margin-top:10px;color:var(--muted);line-height:1.6}footer{padding:36px 0 60px;color:var(--muted);font-size:14px;border-top:1px solid var(--line)}footer .grid a{display:flex;align-items:center;min-height:44px;padding:10px 0}footer p a{display:inline-flex;align-items:center;min-height:44px;padding:6px 2px}a:focus-visible,summary:focus-visible{outline:2px solid var(--ink);outline-offset:3px}.skip{position:absolute;left:16px;top:-60px;z-index:10;background:var(--ink);color:var(--on-ink);padding:10px 18px;border-radius:999px}.skip:focus{top:12px}@media(max-width:700px){.two{grid-template-columns:1fr}.nav nav a:not(:last-child){display:none}td.c{width:70px}th,td{padding:12px 6px;font-size:14px}}`;

function shell(o: { origin: string; path: string; title: string; desc: string; body: string; ld: unknown[] }) {
  const url = o.origin + o.path;
  const ogImage = `${o.origin}/og-image.jpg`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(o.title)}</title><meta name="description" content="${esc(o.desc)}"><link rel="canonical" href="${esc(url)}"><link rel="alternate" hreflang="en" href="${esc(url)}"><link rel="alternate" hreflang="x-default" href="${esc(url)}"><meta property="og:type" content="article"><meta property="og:site_name" content="Ceyo"><meta property="og:title" content="${esc(o.title)}"><meta property="og:description" content="${esc(o.desc)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(ogImage)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Ceyo — your personal AI bots"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(o.title)}"><meta name="twitter:description" content="${esc(o.desc)}"><meta name="twitter:image" content="${esc(ogImage)}"><meta name="twitter:image:alt" content="Ceyo — your personal AI bots"><link rel="icon" href="/favicon.ico?v=ceyo-official-2" sizes="16x16 32x32 48x48 64x64"><link rel="icon" type="image/png" sizes="192x192" href="/app-icon-192.png?v=ceyo-official-2"><link rel="apple-touch-icon" sizes="180x180" href="/app-icon-180.png?v=ceyo-official-2"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&family=Instrument+Serif&display=swap"><style>${CSS}</style>${o.ld.map((x) => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, "\\u003c")}</script>`).join("")}</head><body><a class="skip" href="#main">Skip to content</a><div class="wrap"><header class="nav"><a class="brand" href="/">Ceyo</a><nav><a href="/compare">Compare</a><a href="/pricing">Pricing</a></nav></header><main id="main">${o.body}</main><footer><h3 style="color:var(--ink);font-weight:500;margin-bottom:12px">Ceyo vs other AI tools</h3><div class="grid">${TOOLS.map((t) => `<a href="/compare/${t.slug}">Ceyo vs ${esc(t.name)}</a>`).join("")}</div><p style="margin-top:24px">Comparisons describe each product's main public offering as of January 2027 and may change. Product names belong to their owners.</p><p style="margin-top:24px"><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/subscription-terms">Subscription &amp; refunds</a> · <a href="/cookies">Cookies</a> · <a href="/contact">Contact</a></p></footer></div></body></html>`;
}

const cta = `<a class="btn" href="/pricing">Free to start, no card</a><a class="btn ghost" href="/compare">All comparisons</a>`;


const cleanCta = `<a class="btn" href="/pricing">${CLEAN_CTA}</a><a class="btn ghost" href="/compare">All comparisons</a>`;

function renderCleanComparePage(page: CleanPage, origin: string): string {
  const rows = page.rows
    .map(
      ([label, competitor, ceyo]) =>
        `<tr><th scope="row" style="font-weight:400">${esc(label)}</th><td>${esc(competitor)}</td><td>${esc(ceyo)}</td></tr>`,
    )
    .join("");
  const body = `<section class="hero" style="border:0"><p class="eyebrow">Comparison</p><h1>Ceyo vs ${esc(page.name)}</h1><p class="lead">${esc(page.shortAnswer)}</p>${cleanCta}</section>
<section><h2>${esc(page.name)} vs Ceyo at a glance</h2><table><thead><tr><th scope="col"></th><th scope="col">${esc(page.name)}</th><th scope="col">Ceyo</th></tr></thead><tbody>${rows}</tbody></table></section>
<section><h2>Same job, twice (illustrative workflow)</h2><p class="lead" style="margin-bottom:16px"><em>Job: ${esc(page.workflowJob)}</em></p><div class="two"><div><h3>In ${esc(page.name)}:</h3><p>${esc(page.workflowCompetitor)}</p></div><div><h3>In Ceyo:</h3><p>${esc(page.workflowCeyo)}</p></div></div></section>
<section><h2>Pricing</h2><p class="lead" style="margin-bottom:12px">${esc(page.pricingCompetitor)}</p><p>${esc(CEYO_PRICING_BOX)}</p>${cleanCta}</section>
<section><h2>When ${esc(page.name)} is better</h2><p class="lead">${esc(page.whenBetter)}</p></section>
<section><h2>Questions</h2>${page.faqs.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}</section>
<section><h2>Alternatives</h2><p class="lead">${esc(page.alternatives)}</p>${cleanCta}</section>`;
  const ld = [
    { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: page.faqs.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
    { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: `${origin}/` }, { "@type": "ListItem", position: 2, name: "Compare", item: `${origin}/compare` }, { "@type": "ListItem", position: 3, name: `Ceyo vs ${page.name}`, item: `${origin}/compare/${page.slug}` }] },
  ];
  return shell({ origin, path: `/compare/${page.slug}`, title: page.metaTitle, desc: page.metaDescription, body, ld });
}

const an = (kind: string) => (/^[aeiou]/i.test(kind) ? "an" : "a");

export function comparePage(tool: Tool, origin: string): string {
  const clean = CLEAN_PAGES[tool.slug];
  if (clean) return renderCleanComparePage(clean, origin);
  const title = `Ceyo vs ${tool.name} (2027): features, use cases and which to choose`;
  const desc = `Ceyo vs ${tool.name}: ${tool.name} is ${an(tool.kind)} ${tool.kind} by ${tool.maker}. Compare features, pricing, workflows and when each wins for whole projects.`;
  const rows = CEYO_FEATURES.map((f) => { const y = tool.has.includes(f); return `<tr><th scope="row" style="font-weight:400">${esc(FEATURE_LABELS[f])}</th><td class="c yes">✓</td><td class="c ${y ? "yes" : "no"}">${y ? "✓" : "—"}</td></tr>`; }).join("");
  const missing = CEYO_FEATURES.filter((f) => !tool.has.includes(f)).map((f) => FEATURE_LABELS[f].toLowerCase());
  /** What switching actually changes, built only from the feature flags above: never claims the other tool lacks something its main offering covers. */
  const switchText = missing.length
    ? `Switching changes how the work gets done, not just where you chat. ${tool.name} is built for ${tool.bestFor}. What Ceyo adds on top is what ${tool.name} does not focus on: ${missing.slice(0, 5).join("; ")}${missing.length > 5 ? `, plus ${missing.length - 5} more capabilities from the table above` : ""}. In practice that means you hand Ceyo a whole project — research, writing, code, follow-ups — and its bots keep working in a cloud workspace while you do something else, instead of waiting for your next message.`
    : `The two cover similar ground. The difference is the setup: Ceyo puts a team of specialist bots on the job, working in a cloud workspace, so a whole project keeps moving — research, writing, code, follow-ups — while you do something else.`;
  const faqs = [
    [`Is Ceyo a ${tool.name} alternative?`, `Yes, if you want more than ${an(tool.kind)} ${tool.kind}. ${tool.name} is strong for ${tool.bestFor}. Ceyo is built for work that keeps running: bots working in a cloud workspace that browse, code and follow schedules for you.`],
    [`What can Ceyo do that ${tool.name} does not?`, missing.length ? `Out of the box, ${tool.name} does not focus on: ${missing.slice(0, 5).join("; ")}.` : `Both cover similar ground; Ceyo bundles everything in one place with personal bots.`],
    [`When should I choose ${tool.name}?`, `Choose ${tool.name} for ${tool.bestFor}. Choose Ceyo when you want bots that work for you around the clock across your apps and the web.`],
    ["How much does Ceyo cost?", `Plans start at $${PLAN_PRICES.plus.monthly}/month (Plus), with Pro at $${PLAN_PRICES.pro.monthly} and Ultra at $${PLAN_PRICES.ultra.monthly}; in Egypt plans start at EGP ${EGYPT_PLAN_PRICES_EGP.plus.monthly}/month. Free to start with one bot, no card needed. Plus $20, Pro $60 and Ultra $120 a month. `],
    ["Can I use both?", `Yes. Many people keep ${tool.name} for ${tool.bestFor} and use Ceyo bots for tasks that run in the background.`],
    [`Can Ceyo fully replace ${tool.name}?`, `It can, if you want ongoing work done for you — not just answers in a chat. If you only ever need ${tool.bestFor}, ${tool.name} on its own is enough and Ceyo would be overkill. Ceyo earns its place when tasks repeat, run in the background, or span several apps at once.`],
    [tool.has.includes("cloudComputer") ? `Does Ceyo keep working after I close the app, like ${tool.name}?` : `Does Ceyo keep working when I close the app?`, tool.has.includes("cloudComputer") ? `Both run in the cloud. The difference is what they do there: Ceyo's bots are personal — you talk to them in the app or in Telegram, by text or voice — and they handle whole projects across your apps, on routines you set, instead of a single session.` : `${tool.name}'s main offering is ${an(tool.kind)} ${tool.kind} for ${tool.bestFor}: it works while you are talking to it. Ceyo's bots work in a cloud workspace, so a task you hand over keeps running after you close the app, and the result lands in your chat.`],
    [`Is there a free plan if I am switching from ${tool.name}?`, `Yes — free to start with one bot, no card needed, so you can try Ceyo while you keep using ${tool.name}. Plus $20, Pro $60 and Ultra $120 a month. `],
  ];
  const body = `<section class="hero" style="border:0"><p class="eyebrow">Comparison · ${esc(tool.kind)}</p><h1>Ceyo vs ${esc(tool.name)}</h1><p class="lead">${esc(tool.name)} by ${esc(tool.maker)}: ${esc(tool.about)} Ceyo gives you personal AI bots that work in a cloud workspace for each conversation and task, so they keep working after you close the app.</p>${cta}</section>
<section><h2>The short answer</h2><div class="two"><div><h3>Pick ${esc(tool.name)} if…</h3><p>You mainly need ${esc(tool.bestFor)}.</p></div><div><h3>Pick Ceyo if…</h3><p>You want bots that browse websites, write and run code, talk with you by voice in the app, connect to your apps after you approve each account and repeat tasks on a schedule — 24/7, from the web or Telegram.</p></div></div></section>
<section><h2>Feature by feature</h2><table><caption style="text-align:left;padding-bottom:10px;color:var(--muted)">Feature comparison: Ceyo and ${esc(tool.name)}</caption><thead><tr><th scope="col">Capability</th><th scope="col" class="c">Ceyo</th><th scope="col" class="c">${esc(tool.name)}</th></tr></thead><tbody>${rows}</tbody></table></section>
<section><h2>What actually changes if you switch</h2><p class="lead">${esc(switchText)}</p></section>
<section><h2>Pricing</h2><p class="lead">Ceyo: free to start with one bot, no card; Plus $20, Pro $60 and Ultra $120 a month. </p>${cta}</section>
<section><h2>Questions</h2>${faqs.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}</section>`;
  const ld = [
    { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqs.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
    { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Compare", item: `${origin}/compare` }, { "@type": "ListItem", position: 2, name: `Ceyo vs ${tool.name}`, item: `${origin}/compare/${tool.slug}` }] },
  ];
  return shell({ origin, path: `/compare/${tool.slug}`, title, desc, body, ld });
}

export function compareIndex(origin: string): string {
  const body = `<section class="hero" style="border:0"><p class="eyebrow">Comparisons</p><h1>Ceyo vs every AI tool</h1><p class="lead">Honest side-by-side comparisons of Ceyo with ${TOOLS.length} popular AI assistants, coding agents, app builders and automation tools.</p>${cta}</section><section><h2>How to choose</h2><p class="lead">Start from the job, not the brand: if you need one answer or one file edited, a chat assistant or a code editor is the fastest tool. If the work keeps coming back — research every morning, content every week, code and follow-ups across your apps — that is the job Ceyo's bots are built for: they work in a cloud workspace, so whole projects keep moving after you close the app. Every page below compares one tool with Ceyo feature by feature, with pricing and the questions people actually ask before switching.</p></section><section><div class="grid">${TOOLS.map((t) => `<a class="card" href="/compare/${t.slug}"><h3>Ceyo vs ${esc(t.name)}</h3><p>${esc(t.kind)} · ${esc(t.maker)}</p></a>`).join("")}</div></section>`;
  return shell({ origin, path: "/compare", title: `Ceyo vs ChatGPT, Claude Code, Manus and ${TOOLS.length - 3} more AI tools (${TOOLS.length} comparisons)`, desc: `Compare Ceyo with ${TOOLS.length} AI tools: ChatGPT, Claude Code, Gemini, Cursor, Manus, Devin, Perplexity and more.`, body, ld: [{ "@context": "https://schema.org", "@type": "ItemList", itemListElement: TOOLS.map((t, i) => ({ "@type": "ListItem", position: i + 1, url: `${origin}/compare/${t.slug}`, name: `Ceyo vs ${t.name}` })) }] });
}

export function compareResponse(request: Request, slug?: string): Response {
  const { host, origin: reqOrigin } = requestHostOrigin(request);
  const origin = canonicalOrigin(host, reqOrigin);
  let html: string;
  if (slug) { const t = TOOLS.find((x) => x.slug === slug); if (!t) return new Response("<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"robots\" content=\"noindex,nofollow\"><title>Not found — Ceyo</title></head><body><h1>Page not found</h1><p><a href=\"/compare\">All comparisons</a> · <a href=\"/\">Ceyo home</a></p></body></html>", { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", "X-Robots-Tag": "noindex, nofollow" } }); html = comparePage(t, origin); }
  else html = compareIndex(origin);
  return new Response(withMarketingTags(html), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=300", "Vary": "x-forwarded-host" } });
}
