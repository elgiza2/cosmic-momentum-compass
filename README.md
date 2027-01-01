# Ceyo — Homepage Start button reads free/no card (1 Jan 2027)

## Current work
Owner approved: the homepage "Start for $1" button contradicted the hero line "Free to start, no card" and read as a paywall before signup. Home-mode `startCta` in buildLanding.ts now reads "Start free, no card" (Arabic: ابدأ مجانًا من غير بطاقة) on the header, hero and bottom CTA buttons. The button still opens `/auth?mode=signup` directly, never checkout or Welcome. Invite, pricing, country and SEO surfaces keep their existing copy and links unchanged.

## Verification
- Vitest buildLanding 50/50 (new label + signup-direct assertions in English and Arabic); publish guard OK; production build succeeds. The wider landing folder shows 13 pre-existing failures (landingContent/landingI18n/publicSurface) that reproduce identically on clean origin/main without this change.
- Pending: production publish, then live-verify on ceyo.si that the homepage button shows the new label and still opens signup.

---
# Ceyo — Telegram Mini App signup fix (31 Dec 2026)

## Current work
Owner: "Sign up as <user>" in the Telegram Mini App failed with auth_failed_404, the name/username showed twice, and the Mini App was not fullscreen. Root cause: telegram.ceyo.si 302-redirects to t.me/Ceyoai, so the Mini App loads from another host and the client branched to the deleted Supabase telegram-tasks-bot function (live 404 verified). Fix: client always posts initData same-origin to /api/public/channels/telegram-auth and the server drops its hostname gate (signed fresh initData HMAC is the credential); auth intro shows the name once in the button and only @username below when different; initTelegramWebApp now requests Telegram fullscreen (Bot API 8.0+, expand fallback) and mirrors safe/content insets into --safe-* on inset/fullscreen/viewport events.

## Verification
- Vitest telegramAuth 6/6 (same-origin endpoint + fullscreen request covered). Live before fix: legacy function 404 NOT_FOUND, telegram.ceyo.si 302 to t.me/Ceyoai, other hosts 403 telegram_only.
- Pending: production publish, then endpoint must answer 400 no_init_data (not 403/404) on web.ceyo.si and owner retests signup inside Telegram; real Telegram session proof is owner's phone.

---

# Ceyo — Referral Start goes to signup, then Plans (31 Dec 2026)

## Current work
Owner: on the referral invite page (/referral/:code) the "Start for $1" CTA must go to normal signup first, not payment immediately. Invite-mode landing links now point to /auth?mode=signup&redirect=/settings/plans with ?ref=<code> appended (InvitePage appLink), so the code is stored/attributed through signup and AuthPage lands the new user on Plans/pricing after signup. absoluteAuthRedirect also preserves a valid ?ref= through OAuth/email-confirmation round trips. Main landing Start, header brand-only, and removed ladder explanation are unchanged.

## Verification
- Vitest referral invite (2) + authNavigation (3) pass; publish guard OK; production build succeeds. Full buildLanding file has 8 pre-existing failures from the Dec 31 priceless/header changes (Egypt/pricing-table/mobile-header expectations), untouched by this change.
- Pending: production publish + live referral proof; no real payment.

---

# Ceyo — Reply order organized (31 Dec 2026)

## Current work
Owner: organize how replies work. One fixed sequence now stated in prompt.ts: (1) separate short reply before execution, (2) live thinking status from its dedicated system prompt, max 3 words naming the real current action, (3) final reply short and organized — answer first, at most 3 bullets each starting with a bold label, user's language only, each source linked once inline. Enforcement in replyClean.ts (applied before save/stream): stray Chinese/CJK fragments stripped from Arabic/English replies (a reply actually in Chinese is untouched), duplicate source links removed keeping the first inline mention, orphan trailing sources heading and lone-punctuation/empty-bullet lines dropped.

## Verification
- Vitest replyClean + statusPrompt targeted (see commit). Pending: production publish + owner phone verdict on a real Arabic task reply.

---

# Ceyo — Separate checkout page actually reachable (30 Dec 2026)

## Current work
Owner reported no separate payment page. Root cause: /checkout existed only in the TanStack route tree; the web app SPA router (src/routes-app/AppRoutes.tsx) had no /checkout route, so Subscribe taps on web.ceyo.si matched "*" and bounced home, and landing pricing Subscribe still linked to /welcome?plan=... Fix: CheckoutPage added to the SPA router at /checkout (guarded, Configure your plan full page, tier/interval/gift from URL, plan= alias), /billing/checkout redirects to /checkout, landing pricing + $1 CTAs link straight to /checkout?tier=...&interval=monthly, and old /welcome?plan= links land on /checkout via welcomeGate. Final link: https://web.ceyo.si/checkout?tier=plus&interval=monthly

## Verification
- Vitest targeted: AppRoutes + welcomeGate + buildLanding + p11Fixes + p12Fixes + WelcomeGate 85/85. tsc --noEmit clean.
- Pending: production publish to mrelgizas-5673/ceyo + live mobile proof, real payment by owner only.

---

# Ceyo — Checkout page, no currency switcher, press-menu/GET/Kashier fixes (30 Dec 2026)

## Current work
Owner: delete the Global/Egypt currency buttons everywhere (Plans, checkout, landing pricing — region is auto-detected only); checkout is a full separate page at /checkout (Configure your plan, local methods first with real brand marks: Vodafone Cash, Apple Pay, Google Pay, Visa/Mastercard/Amex, PayPal/Klarna/Pix/Alipay/WeChat/Cash App/Revolut/Kakao/Naver per country), not a sheet/modal; Plans/Gift/Developers navigate to it (Android keeps Google Play). Also publishing the pending local fixes: press-menu CSS specificity (small menu above the message), plain read GET to any site without approval, Kashier key fallback when Vault is empty, LiveKit typed commands. Production is mrelgizas-5673/ceyo (ceyo-sigma.vercel.app) behind Cloudflare Worker ceyo-proxy.

## Verification
- Build succeeds, publish guard OK. Vitest: CheckoutBox + p12Fixes + regions 11/11, checkoutDisclosure 7/7, CheckoutSheet passed in combined run.
- Pending: live proof on domains (checkout page, no currency buttons, press menu mobile), Dodo webhook registration + secret in Supabase/Vault, Kashier dashboard confirmation, config-status ready (TELEGRAM_ADMIN_IDS), real payment by owner only.

---

# Ceyo — Owner five fixes (30 Dec 2026)

## Current work
Pricing page: plan tagline and the offer line above the card removed (owner order, nothing else changed). Checkout: Configure your plan, local methods first (Egypt Vodafone Cash first), OR, Card, New payment method, Billing information with country + optional address, terms, big white Agree, Subscribe & Pay, secure-payment line, no saved cards. Root cause of "Payments are not available right now" for Global: Dodo key lookup searched provider "dodo_payments_api_key" while the key is stored as provider "dodo" in Supabase provider_api_keys — mapping added (keys stay in Supabase/Vault only). Dodo webhook endpoint /api/public/dodo-webhook added (Standard Webhooks signature, secret from provider_api_keys "dodo_webhook_secret"/Vault, settlement re-verifies with Dodo); Kashier webhook already existed per-order. Referral: share link now opens the approved invite page /referral/:code (original live bots, inviter first name from ref-visit, Get your first month for $1, $1/$2/$6 then $20, attribution stored + carried into signup). Long-press menu: definitive cx-press-menu layer — one small rounded rectangle directly above the message, content-height only, reactions + icon row, tap outside closes. Bot: plain GET to ceyo.si/*.ceyo.si no longer demands external-site approval after a sensitive read (data-carrying shapes still gate).

## Verification
- tsc --noEmit clean. Vitest: egressPolicy + secrets 21/21; CheckoutSheet Egypt test passes alone (full-file runs hit slow-environment timeouts).
- Pending: production publish to mrelgizas-5673/ceyo + live proof per item, Dodo/Kashier dashboard webhook registration, real payment by owner only.

---

# Ceyo — Full cleanup & launch readiness (29 Dec 2026)

## Current work
Internal cleanup pass + honest launch certification in docs/LAUNCH-READINESS.md (verdict NO-GO until production flipping, migrations, OTP and real Kashier payment are proven). TypeScript errors 11 -> 0 (`npm run typecheck` added): reducto/tavily added to the key-pool provider union + env map (their env fallback could never work), pending-checkout type declares orderId/check, Play purchase recovery filters by product (recovering any earlier purchase previously counted as success for the plan being bought; new playRestore tests), scheduler OIDC bytes typed. SSRF fallback hole closed (blocked/private URLs no longer reach the extractor fallback; dead isBlockedHost now used). Dead files removed (zero repo references): InternalBrowserCard, CardPreview, GiftCardArt, verify-vault-glass. Owner fixes: Earn drawer icon was white-on-white, now visible pink; referral copy says friends "take the offer" (ياخدوا العرض), never "pay $1" — counting rule unchanged. ~32 zero-reference dependencies and parked orphans (People, wallet views, MorningRecordCard) documented for separate owner-approved changes, not removed blindly.

## Verification
- tsc --noEmit clean; targeted vitest 14/14 (playRestore/providerKey/reductoParse/CheckoutSheet); publish guard OK + 39/39.
- Pending: merge, review deploy (Vercel daily limit), owner phone verdict, migration approvals, production publish + stability proof.

---

# Ceyo — Unified referral system, one page (29 Dec 2026)

## Current work
Owner: profit/referral had more than one system — unify into ONE clean system. New rule (owner-designed): a referral counts only when the invited person actually pays the $1 intro subscription. Every 5 paid referrals unlocks one stage: stage 1 = 15 free days, stage 2 = 15 more free days, then $10 real usage credit per stage, capped at $250 per user (displayed $10 is really $10 = 10000 credits). One "Earn" page (/settings/referrals; old /settings/free-subscription renders the same page), one settings row, Earn button in the chat header and an Earn pill above Integrations in the drawer. 50% claim removed from the app UI. Server: docs/sql/20261229-referral-unified.sql (referral_rewards, my_referral_progress, claim_referral_reward — atomic per-stage claim, row lock, cap, no self-referral, paid-only counting). SQL not yet applied to production DB (needs owner approval); until then the page shows real paid count + share link via my_referral_summary and claiming is honestly unavailable.

## Verification
- Vitest referral rules 7/7 pass (paid-only ladder, 15+15 days, $10 credit, $250 cap). Production build succeeds.
- Pending: merge, ceyo-review deploy + owner phone verdict, SQL application approval, real $1 referral claim proof.

---

# Ceyo — Bots: no edges, badge/sleep in chat only, plain create picker (29 Dec 2026)

## Current work
Owner follow-up Dec 29, 2026 (approved continuing/publishing despite the project-code warning): bots have no edges anywhere (no border/outline/background/shadow/radius on avatar/body/eyes, no bordered picker tiles — active shape shown by opacity/scale only). The blue badge above the head and sleep happen only inside the chat while working (BotAvatar context="chat" in HubChat header/empty/message/working rows; badge only in working/thinking/done, sleep only in chat cycle/state/long-press). Everywhere else: no badge, never sleep. Create/edit bot shows all nine clean with no additions or interactions, blinking only (context="plain": idle, no cycle/badge/pointer/neighbour reactions, face animation off). Previous pass: owner approved preview v22 («ممتاز ضيفهم ف التطبيق بقا بالشكل ده») and approved continuing/publishing despite the project-code warning. The nine approved bots (Ceyo red, Anchor, Challenger, Quietflame, Stargazer, Storyweaver, Sunbeam, Wanderer, Wildcard) are now live in the app everywhere BotAvatar renders (list, chat, profile, create/edit picker, groups, calls): their own original eyes as a separate layer over their own body (public/brand/characters/live/*-body/eyes.webp, extracted from the approved preview — no redrawn/composite eyes, no icons on them, no yellow presence dot), face reactions (blink, working focus, curious wide+glow, thinking tilt, happy, surprise, sleep, look left/right), body modes cycling per bot with phase offsets, and the blue status badge riding the top-left of the head (dots stretch into Working/Done). Large avatars (>=54px) are interactive: tap = happy/Done then Working + neighbours look, double-tap = spin, drag = follows finger and springs back, long-press = sleep then surprise, hover = leans toward cursor. Real state wins over the cycle (tool/talking = working, thinking, done, sleeping, error). Aurora, Shodi and My friend/lavender removed from the roster; saved looks using them (and black Ceyo) map onto approved bots (black -> original red Ceyo). CSS-driven modes (one timer per avatar), reduced-motion respected.

## Verification
- Vitest botLooks + HubParts 9/9 pass. Pending: production build, merge, ceyo-review deploy + owner phone verdict.

---

# Ceyo — Autonomous Operations Ecosystem (29 Dec 2026)

## Current work
Internal daily ecosystem on the existing Control Center scheduler/dashboard (docs/AUTONOMOUS-ECOSYSTEM.md): Agent & Multi-Agent Operations 09:30, Cloud Computer/Browser/Resource 10:00, Sandbox/Isolation/Tools 10:30, Memory & AI Evaluation 11:00, Model & Provider 11:30, SEO Technical 12:00, SEO Intelligence 12:30, consolidated ecosystem report 13:00 Africa/Cairo — after safe fixes only (transient-probe retry recovery; nothing destructive/paid/credential/auth-changing automatic). Real evidence only: aggregate job/computer/browser/MCP/memory counts, stuck>2h and failed-24h jobs, anonymous admin guard, provider names/active rows (values never read), live robots/sitemap/canonical/title/description/JSON-LD/hreflang, duplicate-title check. Unknowns stay unknown: backup/restore, provider billing, Search Console/backlinks/rankings/AI-search visibility, live desktop interaction, isolated attack tests, AI evaluation runner. Report separates safe fixes applied / pending approval / unknown. No mass-generated SEO pages.

## Verification
- Pending: guardian tests, production build, merge, ceyo-review deploy + live check, migration application approval, first scheduled cycle on production.

---
# Ceyo — Security Guardian (29 Dec 2026)

## Current work
Owner approved building Ceyo Security Guardian and publishing despite the project-code warning. Daily audit at 04:00 Africa/Cairo via GitHub Actions OIDC (security-guardian.yml, server gate + Cairo-date dedupe, pause/resume, run history in security_guardian_runs/state, service-role only RLS). Real checks each run: security headers + clickjacking on ceyo.si/web.ceyo.si, unauthenticated probes of owner/chat APIs, sensitive-file exposure (.env, .git/config, markers only, bodies never stored), secret-pattern scan of public HTML (masked fingerprints, service_role JWT = critical, anon JWT ignored), anonymous RLS read probes on private tables, CORS wildcard+credentials, HTTP->HTTPS, admin API cache-control. Workflow also runs npm audit + gitleaks. Owner-only dashboard /security-guardian (score, severity counts, findings with approve/reject, history, Run Audit/Remediation, pause/resume) and owner API /api/security-guardian. No risky auto-remediation: medium/high findings wait for owner approval. Honest limits: cross-user A/B and AI prompt-injection depth tests are not in the automated cycle; report says so.

## Verification
- Vitest security guardian 5/5 + perf guardian 4/4 pass. Production build succeeds.
- Pending: merge, ceyo-review deploy + live check, migration applied on production Supabase for history persistence, owner verdict.
---

# Ceyo — Reliability Guardian + Control Center (29 Dec 2026)

## Current work
Reliability Guardian: daily 05:00 Africa/Cairo audit (synthetic surface/health/auth-guard checks, DB/queue/agent table probes, stuck-job detection, incidents, bounded-retry recovery, owner dashboard at /reliability-guardian). Control Center: unified registry + Cairo windows (Performance 03:00, Security 04:00, Reliability 05:00, Observability 05:30, Quality 06:00, Backup 06:30, FinOps 07:00, Privacy 07:30, Product 08:00, consolidated 09:00) via one GitHub Actions OIDC workflow, centralized deduped alerts, change-management records, owner dashboard at /control-center. Unknown/unavailable is never shown as healthy; backup/restore and provider billing are honestly unverified from inside the app. Migration 20261229200000 (reliability/control runs+state+changes, RLS service-only) is in code, not applied to production — history persists only after owner-approved application. Scheduled runs start once this reaches the production deployment the workflow targets (web.ceyo.si).

## Verification
- Guardian logic tests 13/13 (registry windows/DST, status derivation, alert dedupe, reliability scoring/incidents, control aggregation), build succeeded. Pending: merge, ceyo-review deploy + owner verdict, migration application approval, first scheduled cycle on production.

---

# Ceyo — black SEO page removed entirely (29 Dec 2026)

## Current work
Owner: the black SEO text page still appeared after PR #110. StaticHomeSeo is now deleted from the index route altogether (and its .static-home CSS), so no code path on "/" can paint that copy on any host; every fallback is the BootShell chat frame. The real landing host still gets full server HTML from hostRouting.server.ts. Built client assets verified free of the SEO copy and static-home class.

## Verification
- domains tests 137/137, build succeeded. Pending: merge, ceyo-review deploy + owner phone verdict (hard refresh).

---

# Ceyo — extreme performance pass (29 Dec 2026)

## Current work
Owner ordered the extreme-performance mission applied in Ceyo. Baseline: review `/` TTFB 1.02–1.31s from iad1, first paint preloading Company/Docs/Developers/Startups JS+CSS the app home never uses. Fixes: those pages are true lazy route components (head metadata in light modules, SSR trust pages unchanged), Vercel functions pinned to fra1, assets SW + navigation preload on ceyo-review host, Speculation Rules prefetch for /pricing + /welcome, React Query stale 60s/gc 10m/no focus-refetch storm, unused CloudFront preconnect removed. Full audit, numbers and ranked remaining bottlenecks: docs/PERFORMANCE.md.

## Verification
- Vitest company/docs/developers/registerSW: 34/34 pass. Production build succeeds.
- Pending: merge, ceyo-review deploy, live preload/TTFB re-measure + owner phone verdict.

---

# Ceyo — black SEO text page on app/review hosts (29 Dec 2026)

## Current work
Owner screenshot: ceyo-review `/?chat=…` painted a black page of SEO text ("Fire your chatbot. Hire a crew." + pricing copy + links) instead of the chat. Root cause: the index route's ClientOnly fallback was StaticHomeSeo on every host, and a dark-theme override painted it black; whenever the app chunk was slow to mount, that copy was the page. Landing hosts never reach this route (hostRouting.server.ts serves full landing HTML first), so the fallback is now the BootShell chat frame on app/web/review/telegram hosts, and the SEO copy survives only as the light landing-preview (?landing=1) suspense fallback, never black.

## Verification
- Pending: tests, build, merge, ceyo-review deploy + owner phone verdict.

---

# Ceyo — black screens, speed, last message above composer (29 Dec 2026)

## Current work
Owner: still black screens and slowness on ceyo-review; last message not directly above the composer. Root causes: (1) boot/lazy fallbacks were empty black divs while ~300KB of app CSS (incl. deferred.css, which is explicitly never needed for first paint) blocked the app mount; (2) composer clearance was stacked three times (scroll padding 110px + column padding 80px + sentinel gap), leaving the last message ~190px above the floating composer. Fixes: BootShell chat frame (header pill + composer pill, theme-aware, inline head CSS) replaces every empty black fallback (index, spaMount, LazyFallback); server home copy follows stored theme (no white/black flip); deferred.css loads on idle after mount (app-deferred.css), settings/billing/auth sheets import with their route chunks — spaBoot CSS 156KB in build output; single composer clearance (scroll padding = safe-area + 62px, column padding 8px) so the last message sits ~8px above the composer.

## Verification
- Vitest routeHelpers 31/31 pass. Production build succeeds (guard included).
- Pending: merge, ceyo-review deploy + owner phone verdict.

---
# Ceyo — app speed, loading screens removed (29 Dec 2026)

## Current work
Owner: work on app speed and remove loading screens. Root cause found: the 18-line pass-through SettingsShell was lazy-loaded and gated the whole app behind an extra chunk + skeleton screen; it is now a static import. All visible loading screens removed (boot skeleton, LazyFallback, router pending skeleton, session skeleton, onboarding "One moment", hub spinners, telegram-pay) — themed background only, previous page stays painted in-app via DeferredRoutes. Speed: main text fonts no longer render-blocking (async load with swap, started immediately instead of after window load); next-hop warm-up starts at 600ms with a 1.5s idle deadline (was 4s/10s), budget 3 hops, welcome→auth+hub and home→library added; TanStack router preloads on intent with 30s preload stale time; query staleTime 30s + gcTime 5m; onboarding gate skips the session round-trip for a known account id.

## Verification
- Vitest routeHelpers + OnboardingGate (both) + lazyPages: 77 tests, updated for no-loading-screen behavior.
- Pending: production build, ceyo-review deploy + owner phone verdict.
---

# Ceyo — message press strip empty-box fix, connectors retry (29 Dec 2026)

## Current work
Owner screenshot: long-press menu rendered as a huge empty box. Root cause: an older sheet rule pinned `bottom:12px !important` while the strip is anchored by inline `top`, stretching it top-to-bottom. Strip is now content-height only (`bottom/right/height:auto`, both themes), extra-reaction row height accounted in anchoring. Connectors unavailable message: catalogue load now auto-retries once and the home error carries a Retry button instead of dead-ending; real Composio catalogue only, no fake apps. Note: on the ceyo-review deployment the server has no provider/service keys, so live catalogue/accounts can still report unavailable there until keys are present in that project's env.

## Verification
- Pending: tests, build, ceyo-review deploy + owner phone verdict.

---

# Ceyo — profile swipe animation, integration icon colors fixed (29 Dec 2026)

## Current work
Owner: animate moving between bot-profile sections, allow sideways swipe between them, and fix integration icons (still broken after the one-library pass). Profile panels now slide in from the direction of travel (tab tap, keyboard, or horizontal swipe on the panel; vertical scroll stays native, RTL mirrored, reduced-motion respected) and the tab capsule cross-fades its active pill. Integration icons: root cause was brand-color keys written in a different slug format than the catalogue (`googlesheets` vs `google_sheets`), so most glyphs fell back to black and letter tiles were plain. Colors now live beside the glyphs in `brandIcons.ts` with the same slug normalization; every curated app (103/103) resolves a brand color — 74 render their Simple Icons glyph in brand color on the white tile, the 29 Simple Icons does not carry (Slack, LinkedIn, Microsoft…) get the same tile in brand color with a white initial, and long-tail apps get a stable palette color. Still one library only, no favicons/provider logos.

## Verification
- IntegrationRow + BotProfilePage tests 11/11 pass (incl. curated color coverage and swipe direction); production build succeeds.
- Pending: ceyo-review deploy + owner phone verdict.

---

# Ceyo — root fix: one publisher, speed, fixed prices (29 Dec 2026)

## Current work
Owner approved items 1-3 (OTP and Kashier test are his later steps). Duplicate Vercel project `cosmic-momentum-compass` (team elgizanewio-8265) paused with preview deployments disabled and always-ignore build step; its alias returns 503, ceyo.si unaffected. Cloudflare DNS for ceyo/www/web/app/telegram verified pointing at the single production Vercel target behind Worker `ceyo-proxy`. StaticHomeSeo first paint now matches the white landing (was black #0a0a0b, the black flash before the light page). Public landing HTML cache strengthened (max-age=300, s-maxage=3600, stale-while-revalidate=86400; personalised links stay private). Prices unchanged from the single catalogue `src/lib/payments/plans.ts` (USD 20/60/120, yearly 199/599/999; Egypt EGP 350/1,050/2,100, yearly 3,500/10,500/21,000; intro ladder Plus $1/$2/$6, Pro $5/$10/$18, Ultra $10/$20/$36 then regular from month four); publish guard now also blocks the wrong Egypt catalogue seen live (249/749/1,499 and 2,499/7,499/14,999 next to EGP/جنيه).

## Verification
- publish-guard OK (298 files). Vitest plans + buildLanding + serveLanding: 72 passed.
- Pending: build, merge to main (production deploy), live re-checks for flipping/FOUC/prices, owner OTP + Kashier test.

---

# Ceyo — old bot profile restored, groups like it, integrations cleaned (29 Dec 2026)

## Current work
Owner rejected the Grok+Instagram profile. Bot profile restored to the old approved v5 profile (centered avatar/name/description, blue Edit bot pill, Library/Computer tiles, Bot setup/Voice/Alerts grouped cards, green notifications switch). Groups use that same old profile style (centered photo/name/member count, section labels, grouped cards, member rows). Integrations cleaned to his connector screenshots: #1a1a1a page, big title, pill Search, Available/Connected segmented pill, Featured (description left, square icon right), sections with See all, grouped #2c2c2e cards radius 26, square app icons, blue View/Add new account, detail centered icon/name/description, Accounts card with initial avatars + ... menu, Read/Write/Background permission cards (Allow/Ask, blue Add), red Disconnect card. Real connect/disconnect/permissions/multi-account unchanged.

## Verification
- Pending: tests, build, ceyo-review deploy + owner phone verdict.

---

# Ceyo — Grok+Instagram profile, connector screenshots, press menu, message sizes (29 Dec 2026)

## Current work
Owner: bot profile merges Grok Bot with Instagram; integrations exactly like his connector screenshots; user-message press menu like his screenshot; adjust chat message sizes. Profile: Grok centered hero (avatar/name/description/status) + Instagram gradient ring, Activity/Routines/Memories stats, Edit bot/Share profile, highlights, then Grok grouped cards (Bot setup, Voice, Alerts). Integrations: big title, pill Search, Available/Connected segmented tabs, Featured card (description left, big icon right), Productivity/Social/etc. sections with See all, grouped #2c2c2e cards, icon+name+blue View rows; detail centered icon/name/description, Accounts card with initial avatars + ... disconnect menu + blue Add new account, Read/Write/Background permission cards (Allow/Ask/Deny), red Disconnect card. Groups profile gets the same treatment (centered ring avatar, member count, grouped cards). Press menu: wide reactions pill (7 reactions + plus for more) above the message, one 244px card Reply/Copy/Select/Share (+Edit/Delete for own messages). Messages: 16px, 11x16 padding, 24px radius, user max 78%, agent fit-content max 88%. Real connect/disconnect/permissions/multi-account and message actions unchanged.

## Verification
- Vitest: CeyoAppsSettings + BotProfilePage 13 passed, GroupDetails 6 passed. `npm run build` OK. Pending: ceyo-review deploy + owner phone verdict.

---

# Ceyo — Instagram UI integrations/profile/long-press (29 Dec 2026)

## Current work
Owner said the whole Integrations page was bad, the user-message long-press menu was bad, and the bot profile should be Instagram UI. Final layer in `preview-exact.css`: Integrations rebuilt Instagram-style (pure black, plain header, #262626 search, flat rows with hairlines, blue Connect / gray Connected pills, no chevrons, detail with blue Connect/Add, flat accounts/permissions, red Disconnect); bot profile Instagram-style (black, plain header, left bio, gray Edit bot, Library/Computer gray buttons, flat rows, plain white icons, blue switch); long-press menu Instagram DM style (reactions pill above the message, one #262626 card, label left/icon right, red Delete, anchored above the message when it fits, clamped in viewport). Real connect/disconnect/permissions/multi-account and message actions unchanged.

## Verification
- Vitest: CeyoAppsSettings + BotProfilePage 13 passed. Build/guard: see PR. Owner phone verdict pending on ceyo-review.

---

# Ceyo — preview v11 exact + FOUC/links/OTP/ads (29 Dec 2026)

## Current work
Owner-approved preview v11 applied: drawer header Bots + plus on one row with full-width Search bots below; bottom Integrations/user/golden-star buttons rectangular rounded 16, equal 54px; plus menu closes on outside tap or choosing an item; bot live icon (29px, no name) under agent replies; crystal-only snowfall (Snow and Icicles MIT, falling only, no accumulation, reduced-motion/light off); bot profile divider lines start after the icon with consistent blue icon tiles; integrations show per-app account count, Accounts list with direct per-account Disconnect (no dot menu), Add new account. Desktop safeguard: one-row 320px list + chat grid (live check showed drawer across the top / squeezed chat).
FOUC/links/region: StaticHomeSeo fallback is now a full-width styled dark first paint with canonical web.ceyo.si/welcome Start link; region/interval parsing normalizes egypt/EG/annual/month/year to canonical eg/global + monthly/yearly across welcome, signup, plans and billing region (flipping variants do not exist in this commit — a second/older publisher is the remaining cause, outside-repo).
OTP/ads: typed 6-digit codes now get a Verify button (8-digit auto-verify kept, paste unchanged); InitiateCheckout waits for the server quote so value/currency are real (catalogue fallback after 3s); CompleteRegistration survives slow email confirmation via a pending-signup marker (7 days, same browser) instead of dying after 10 minutes.

## Verification
- Vitest: welcomeGate (8) + p12Fixes (4) passed. `npm run guard` OK.
- `tsc --noEmit`: only pre-existing errors in untouched files.
- Pending: build, ceyo-review deploy + owner phone verdict, fresh signup/OTP live test, Pixel/CAPI/GA4 live events, real payment (not approved).

---

# Ceyo — drawer/chat polish (29 Dec 2026)

## Current work
Owner polish pass on phones (`preview-exact.css` + drawer drag in `AgentHubPage`): tidy drawer header (Bots title, search, plus, small gaps), tidy drawer bottom (Integrations capsule, user capsule, clean blue subscription star, equal 52px heights, 8px gaps), chat top buttons floating with no background/borders, floating composer, and drawer open/close performance (transform/opacity only, no blur/shadow repaint or React re-render while dragging; latest finger position always applied), bot profile matched to approved preview (small spacing, exact back button, no Coding/Slack/Meetings), Settings removed from bot long-press menu, light Christmas snowfall over chat/drawer (transform-only, reduced-motion off).

## Verification
- drawerDrag Vitest 5/5. `npm run test:guard` OK. `npm run build` OK.
- Pending: ceyo-review deploy check and owner phone verdict.

---

# Ceyo — approved integrated preview applied (29 Dec 2026)

## Current work
Owner-approved integrated preview v2 + Integrations v2 applied to the real app on phones (`preview-exact.css` last layer + structural edits in `AgentHubPage`, `HubChat`, `BotProfilePage`, `CeyoAppsSettings`).

- Drawer beneath chat (chat slides right 78%, scales .96, 28px radius), Bots title + search + plus, search box below header, Pinned/All bots, 42px avatars with subtitle + pin icon, Integrations capsule with chevron, user capsule without chevron, clean blue subscription star.
- Chat: floating glass menu + bot pill only (no Invite, no top-right More; long-press/context on pill keeps View Profile/Find/Delete), floating pill composer, preview bubbles/cards, thinking avatar + shimmer text, no emoji picker.
- Bot profile: back + "Bot profile" title, 92px avatar, blue Edit bot, Library/Computer tiles, Bot setup, Voice/Speed/Language (real voice settings), Alerts switch.
- Integrations: title Integrations, Connected/Available sections only (no counter, tabs, Featured, categories), white logo tiles with colored brand icons, state text + chevron, detail status pill + blue/red CTA, real accounts/permissions/OAuth/disconnect kept, pagination kept.

## Verification
- Vitest: CeyoAppsSettings (6), BotProfilePage (7), IntegrationRow (5) — 18 passed.
- `npm run test:guard` 37/37. `npm run build` (publish-guard + vite) OK.
- `tsc --noEmit` still has pre-existing errors in untouched files (CheckoutSheet, reductoParse, schedulerAuth, tavilyCore); none in touched files.
- Not verified: signed-in phone visual/drag feel and live chat/payment on the review deployment (owner verdict pending).

---

# Ceyo — menu v5 drawer (29 Dec 2026)

## Current work
Owner-approved menu preview v5 implemented in the real drawer (`AgentHubPage` + `agent-hub.css`); chat design untouched.

- Compact English drawer: top `+` (New Bot/Group/Message) and a small search icon that expands to filter the real bot/group list, `Pinned` primary bot with gold star, flat real `Bots` list exactly like the preview (no category/people sections or empty space; hidden chats stay as one compact row).
- Bottom: Integrations capsule with real colored brand icons (Notion, Google Calendar, Drive, Gmail, WhatsApp, GitHub, Telegram, Discord, `+`; bundled Simple Icons via react-icons, no CDN) opening `/settings/apps`; user capsule with profile photo + first name opening Settings, subscription star beside it opening `/settings/plans`.
- Interactions: drag chat right opens the drawer following the finger (velocity + position snap, chat shifts/scales/rounds via `--drawer-p`); drag drawer/scrim left, scrim tap, or selecting a bot closes. Message swipe-to-reply unchanged (message rows are excluded from the drawer drag). Long-press bot/group menu: Pin/Unpin, Rename (real `updateAgent`/`saveGroup` via askText), Settings (bot profile), Mark Unread, Move to, Hide, Delete (existing confirm; primary bot has no Delete).

## Verification
- Exact-match fix: 54px rows, preview spacing, transform/opacity-only drag with rAF-coalesced `--drawer-p`, no React re-render or blur/shadow repaint while moving.
- Vitest: `drawerDrag` (new, 5), `useSwipeReply` (11), P10, P13 — 25 passed. P10's stale `hub-workspace-btn` assertion (already failing on main) updated to `hub-drawer-user`.
- `node scripts/publish-guard.mjs` OK. `bun run build` OK.
- Not verified: signed-in phone visual/drag feel (needs a live session on device).

---

# Ceyo — Egypt region hotfix (29 Dec 2026)

## Current work
Hotfix for the #58 country lock. On ceyo.si, Vercel overwrites `cf-ipcountry` / `x-vercel-ip-country`, so `/api/public/geo` returned US for Egyptian visitors and checkout dropped EGP / Vodafone Cash.

- Restored the pre-#58 billing region rules: explicit `region=EG` or `Africa/Cairo` still charges Egypt when the platform country cannot be trusted.
- Restored pre-#58 `/api/public/geo` header order, Cairo default display, and landing pricing that does not rewrite region from geo.
- Left the rest of #58 in place: Sarvam, Docs, auth redirect, CAPI, deploy waste, prices.

## Verification
- Related Vitest: billing, geo, billing region, plan prices, landing, checkout, gift cards, P12.
- `node scripts/publish-guard.mjs` and `bun run build`.

---

# Ceyo — launch fixes + Sarvam agents (29 Dec 2026)

## Current work
One branch batches the remaining launch fixes and Sarvam as the primary agent LLM.

- Deploy waste: leftover extract/apply/empty-deploy workflows removed. `agent-routines`, `publish-guard`, and frozen `seo-daily` stay. Vercel `ignoreCommand` skips preview builds and the duplicate `cosmic-momentum-compass` project; production on `ceyo` still builds.
- Charged Egypt region now follows platform country headers. Browser `region=EG` and Cairo timezone cannot buy Egypt prices. Manual Global remains an opt-out.
- Landing Docs links, signed-in `/auth` redirect, CAPI Purchase on verified settle, Arabic font fallbacks, cookie-banner gray-band on the landing iframe.
- Agents call Sarvam when a platform `provider_api_keys` row (`provider = sarvam`) or `SARVAM_API_KEY` is present. Existing Meta/Cerebras/free providers remain the fallback. A 402 / empty-credit response cools Sarvam and skips the rest of its model chain.

## Verification
- `bunx vitest run` on billing, platform country, landing, auth, welcome, plan prices, Sarvam router, key pool (including Sarvam pool rows and 402 skip), P12/P13.
- `node scripts/publish-guard.mjs` OK. `bun run build` OK after restoring `@tonconnect/ui`.
- Headless Chrome: homepage design, Docs in nav, pricing yearly+Egypt table, Arabic landing, drawer CSS at 360/390.

---

# Ceyo — OTP كامل + حمل/تنبيهات: حكم GO/NO-GO (24 ديسمبر 2026)

## الحكم
**NO-GO لصرف إعلانات / حملة كبيرة. GO مشروط لاختبار لايف صغير واحد** (حساب جديد، 3 إيميلات بالكتير) بعد خطوة `--check` تحت.
السبب: SMTP أثبت توصيل magic-link بس، ولسه **مفيش إثبات إن تسجيل جديد بيطلب OTP ويكمل**، والتنبيهات لايف `alerting:false`. الكود في الحزمة دي مصلّح ومتختبر؛ اللي ناقص إثبات حي بالمتصفح (مش هنا: لا دفع، لا نشر، لا متصفح حي).

## أدلة حية اتاخدت في اللين ده (24 ديسمبر، ~13:44 UTC)
- `GET https://web.ceyo.si/api/public/health` → `{"ok":true,"db":true,"alerting":false}` — DB شغال، **التنبيه مش مفعّل**.
- `https://ceyo.si/pricing` شغالة: Free/no card، $20/$60/$120، لادر $1/$2/$6، مصر EGP 350/1050/2100، ومكتوب إن Ultra بس اللي بيرفع حد الاستخدام اليومي — متسق مع فرامل الـ500k تحت، ومفيش أرقام توكن منشورة.
- صفحة auth ما اتقرتش كنص (SPA) — ده مش دليل عطل؛ إثباتها في سكربت المتصفح تحت.
- من المشغّل (مسلّمات اللين): Resend دومين ceyo.si Verified، Supabase SMTP `smtp.resend.com:587` مرسل `support@ceyo.si` محفوظ، Confirm email مفعّل، magic-link وصل Delivered في لوج Resend. **ده يثبت SMTP، مش قالب Confirm signup ولا إكمال OTP.**

## ليه التسجيل اللي فات راح onboarding من غير OTP؟
الكود سليم في النقطة دي: `signUp` لو رجّع session بيروح onboarding، ولو مفيش session (Confirm email شغال) بيروح خطوة `otp-signup` وبيتحقق بـ`verifyOtp type:"signup"`، والـresend بـ`auth.resend type:"signup"`. الذهاب المباشر معناه وقتها كان `mailer_autoconfirm=true` (Confirm مقفول). دلوقتي المفروض مقفول العكس — و`--check` الجديد بيوريه صراحة.

## إصلاحات الحزمة دي (فوق ceyo-ready-otp-scale-dec24)
1. **السكربت كان هيبوّظ الحي**: افتراضياته كانت `hello@ceyo.si` + بورت 465 + 2000 إيميل/ساعة، والحي المثبت `support@ceyo.si:587`. بقى الافتراضي support/587/**30/ساعة** (فرامل خطة مجانية)، وبوابة الكوتة بقت >30 (مش >100) محتاجة `CEYO_AUTH_EMAIL_QUOTA_CONFIRMED=1`، وبورت قابل للظبط `CEYO_AUTH_SMTP_PORT` من {465,587,2465,2587} بس.
2. **`--check` بيوري إثبات OTP**: `mailer_autoconfirm` + `confirm_email_enabled` + `confirmation/magic_link/recovery_template_has_token` (boolean بس، من غير محتوى قالب ولا أسرار). قبل كده ماكانش بيوري لا Confirm ولا القوالب — وهما قلب المشكلة.
3. **التفعيل بيفرض Confirm**: السكربت بيحط `mailer_autoconfirm:false` وبيتحقق منه read-back مع كل الحقول.
4. **أخطاء عربي/إنجليزي**: `translateAuthError` بقى يقرأ `err.code` كمان (مش الرسالة بس) وبيغطي `over_request_rate_limit`؛ رسالة الكود الغلط/المنتهي بقت واحدة صادقة (Supabase ما بيفرّقش)؛ `sendOTP` ما بقاش يرمي `err.code`.
5. **تنبيهات**: دعم `TELEGRAM_ADMIN_IDS` (قائمة) كبديل لـ`ALERT_TELEGRAM_CHAT_ID` مع `TELEGRAM_BOT_TOKEN` احتياطي، وids متعددة بفواصل — في `alert.server.ts` و`alert-test.mjs`. قبل كده ظبط `TELEGRAM_ADMIN_IDS` لوحده كان هيسيب `alerting:false` في صمت.
6. **Cost guard**: env فاضي كان بيتحول `Number("")=0` فيتخنق الحد لـ1 — بقى يرجع للافتراضي.
7. **Turnstile fail-open**: تحميل سكربت معلّق كان بيسمّم كل المحاولات اللي بعدها — بقى بيتصفّر بعد timeout. لسه مقفول افتراضيًا وممنوع تفعيله قبل إثبات native.
8. **Health**: بيوري `freeChatPaused/chatPausedAll` (boolean بس) عشان الفرامل تبان للمراقب.
9. `config.toml`: `email_sent=30` + `enable_confirmations=true` كسجل مقصود (التفعيل الحي بالسكربت/dashboard).
10. siteAuth: شيل ادعاء "expires in 10 minutes" غير المثبت حيًا.

## اختبارات اتعملت هنا
- `node --test scripts/resend-auth-config.test.mjs` → **8/8** (افتراضيات support/587/30، بوابة >30، إثبات قالب/Confirm، read-back).
- `node --test scripts/package-checks.test.mjs` → **2/2** (cost guard + alert alias/throttle، من غير vitest).
- `--dry-run` بمفتاح dummy: الخطة support@ceyo.si:587، 30/ساعة، OTP 6/600ث، حدود IP تحت — ومفيش سر اتطبع.
- `alert-test.mjs` من غير env: بيقف برسالة واضحة (exit 1) — متوقع، التنبيه لسه مش مظبوط.
- اختبارات vitest القديمة (turnstile/costGuard/alert) اتحدّثت في مكانها؛ تشغيلها الكامل محتاج repo.

## حدود الحمل اللي تتظبط (بالترتيب ده)
| الحد | القيمة | ليه |
|---|---|---|
| `rate_limit_email_sent` | **30/ساعة** | فرامل Resend مجاني ~100/يوم؛ الرفع فوق 30 = قرار كوتة مؤكد |
| `mailer_otp_length` / `mailer_otp_exp` | 6 / 600ث | واجهة 6 خانات، انتهاء 10 دقايق |
| `smtp_max_frequency` | 60ث | يطابق عدّاد resend في الواجهة |
| `rate_limit_otp` (IP) | 300/5د | الافتراضي 30 بيكسر NAT محمول مصر |
| `rate_limit_verify` (IP) | 150/5د | ضد تخمين كود 6 أرقام مع انتهاء 10د |
| `rate_limit_token_refresh` (IP) | 450/5د | دخول/refresh تحت CGNAT |
| Chat burst مجاني/مدفوع | 30 / 120 لكل 5د | قبل أي provider call |
| Kill-switch | `CEYO_FREE_CHAT_PAUSED=1` / `CEYO_CHAT_PAUSED_ALL=1` | فرامل تكلفة من غير كود (redeploy بس) |
| Turnstile | **مقفول** | لحد إثبات web+native؛ حدود IP/إيميل هي الحماية دلوقتي |

## قرار كوتة Resend (حمزة — مفيش دفع هنا)
مجاني ≈ **100 إيميل/يوم، 3000/شهر**. التسجيل الواحد بيستهلك 1 تأكيد + resends؛ بافتراض 1.3 إيميل/تسجيل، السقف الآمن ≈ **65 تسجيل/يوم** مع احتياطي 15 إيميل.
- **أ (المقترح دلوقتي)**: حملة صغيرة على قد الكوتة — 30/ساعة، ووقف صرف عند **70 إيميل auth في لوج Resend في اليوم أو 50 تسجيل** أيهما الأول، ومراجعة أرقام حقيقية.
- **ب**: ترقية Resend (سعر/باقة تتأكد من الـdashboard قبل أي قرار) لو الهدف >65 تسجيل/يوم أو burst >30/ساعة — وبعدها بس ارفع `CEYO_AUTH_EMAILS_PER_HOUR` مع `CEYO_AUTH_EMAIL_QUOTA_CONFIRMED=1`.
ممنوع: رفع حد Supabase لـ2000/ساعة على خطة مجانية — بيموت في نص الحملة في صمت.

## قرار المجاني 500k (حمزة — ما اتغيرش حاجة)
free ‏500k/يوم أعلى من Plus الاسمي، والكود بيرفع المدفوع لحد المجاني، فـPlus/Pro ما بيبيعوش توكن أكتر (بيبيعوا بوتات/browser) وUltra بس بيرفع — وده مكتوب صراحة في صفحة الأسعار الحية. الفرامل المقترحة للإطلاق الصغير: سيب الرقم، burst 30/5د + kill-switch جاهز + مراقبة استهلاك يومية، وقرار التخفيض/الـglobal cap بعد أرقام أول حملة صغيرة. أقصى التزام = نشطين مجانيين × 500k توكن/يوم (1000 نشط = 500M/يوم) — التكلفة بالدولار محتاجة سعر provider الفعلي، ما اتخمنش.

## Env vars لسه مطلوبة (أسماء بس، مفيش قيم)
- تنبيه (Vercel + redeploy): `ALERT_TELEGRAM_BOT_TOKEN` + `ALERT_TELEGRAM_CHAT_ID` — أو `TELEGRAM_BOT_TOKEN` + `TELEGRAM_ADMIN_IDS` — أو `ALERT_WEBHOOK_URL`.
- سكربت المشغّل: `CEYO_SUPABASE_MANAGEMENT_TOKEN` (للـ`--check`)، و`RESEND_API_KEY` لو هيتفعّل بالسكربت. اختياري: `CEYO_AUTH_FROM`، `CEYO_AUTH_SMTP_PORT`، `CEYO_AUTH_EMAILS_PER_HOUR`، `CEYO_AUTH_EMAIL_QUOTA_CONFIRMED`.
- فرامل (اختياري، وقت الحاجة): `CEYO_FREE_CHAT_PAUSED`، `CEYO_CHAT_PAUSED_ALL`، `CEYO_FREE_CHAT_BURST_PER_5MIN`، `CEYO_PAID_CHAT_BURST_PER_5MIN`.
- Turnstile (مؤجل): `VITE_TURNSTILE_SITE_KEY`، `CEYO_ENABLE_TURNSTILE`، `TURNSTILE_SECRET_KEY`، `CEYO_TURNSTILE_NATIVE_TESTED`.
- `RESEND_API_KEY` في Vercel لوحده ما بيظبطش Supabase SMTP — الـSMTP بيتحفظ في Supabase (حصل) والسكربت بيقرأ/يظبط من Management API.

---

## سكربت الاختبار الحي للمتصفح (الأب ينفذه — بالحرف)
قواعد: إيميل **جديد تمامًا** عمره ما اتسجل، نافذة incognito، سجّل وقت كل خطوة، ما تدفعش، ما تكررش إرسال بره الخطوات (كل إيميل بيتحسب من 100/يوم). النجاح الكلي = كل ✅؛ أي ❌ = NO-GO ووقف.

**0) إثبات الإعداد قبل أي إيميل** — شغّل `node scripts/resend-auth-config.mjs --check` (بـ`CEYO_SUPABASE_MANAGEMENT_TOKEN` من مخزن الأسرار، ما يتلصقش في شات). لازم يطلع:
`smtp_host=smtp.resend.com`، `smtp_port=587`، `smtp_admin_email=support@ceyo.si`، `confirm_email_enabled=true`، `confirmation_template_has_token=true`، `magic_link_template_has_token=true`، `mailer_otp_length=6`، `mailer_otp_exp=600`، `smtp_max_frequency=60`، `rate_limit_email_sent=30` (أو قيمة مبررة بكوتة مؤكدة)، `rate_limit_otp=300`، `rate_limit_verify=150`، `rate_limit_token_refresh=450`.
- لو `confirmation_template_has_token=false`: في Supabase → Authentication → Emails → Templates → **Confirm signup** و**Magic Link** حط `{{ .Token }}` ككود ظاهر (وخلي اللينك كمان)، احفظ، وارجع للخطوة 0. من غير ده مفيش كود يتكتب أصلًا.
- لو الحدود مختلفة: فعّل بالسكربت (افتراضياته هي جدول الحدود فوق) أو عدّل من Dashboard → Authentication → Rate Limits، وارجع للخطوة 0.

**1) تسجيل جديد**: افتح `https://ceyo.si/auth?mode=signup` → الإيميل الجديد → كلمة سر → إنشاء. ✅ المتوقع: شاشة OTP من 6 خانات (مش onboarding). ❌ لو راح onboarding على طول: Confirm لسه مقفول حيًا — وقف وارجع 0.

**2) وصول الكود**: افتح الإيميل. ✅ من `support@ceyo.si`، في inbox (مش spam) خلال دقيقة، وفيه كود 6 أرقام ظاهر. سجّل زمن الوصول. شيّك لوج Resend: Delivered.

**3) كود غلط**: اكتب كود غلط مرة. ✅ رسالة مفهومة (عربي لو الواجهة عربي) إن الكود غلط/منتهي، ولسه على شاشة OTP.

**4) Resend + إبطال القديم**: قبل 60ث زر resend مقفول/عدّاد شغال ✅. بعد 60ث اضغط resend (إيميل تاني). ✅ كود جديد يوصل؛ جرّب الكود **القديم** ❌ لازم يترفض.

**5) انتهاء 10 دقايق**: استنى 10 دقايق من إيميل الخطوة 4 وجرّب كوده. ✅ يترفض برسالة انتهاء. (دي الخطوة البطيئة الوحيدة؛ ما تتخطاش لو الحكم هيتبني عليها.)

**6) إكمال**: resend مرة أخيرة (إيميل تالت وأخير) → اكتب الكود الصح فورًا. ✅ يدخل ويكمل onboarding/الرئيسية، والحساب بقى مؤكد.

**7) دخول تاني**: سجّل خروج → دخول بالإيميل + كلمة السر. ✅ يدخل من غير OTP تأكيد تاني.

**8) تنبيه من غير PII**: حط env التنبيه على Vercel → redeploy → افتح `https://web.ceyo.si/api/public/health` ✅ لازم `"alerting":true` → شغّل `node scripts/alert-test.mjs` بنفس الـenv ✅ يوصل `[Ceyo alert] alert-test: wiring check (ignore)` على Telegram/webhook (مفيش إيميلات/أكواد/بيانات مستخدم في النص) → اعمل مراقب خارجي كل دقيقة على نفس الـhealth: تنبيه عند non-200 + keyword لو `"alerting":true` اختفت.

**9) فرامل الشات (من غير حرق تكلفة)**: ما تعملش load test على الإنتاج وما تبعتش 31 رسالة عشان تختبر burst. يكفي: health بيوري `freeChatPaused/chatPausedAll`، والحدود متختبرة كوديًا. اختبار pause الفعلي يتعمل بس لو حمزة وافق على نافذة صيانة قصيرة.

**الحكم بعد السكربت**: 0–8 كلها ✅ = GO لحملة صغيرة بسقف الكوتة في قسم Resend فوق. أي ❌ = NO-GO، والخطوة اللي وقعت هي الـblocker بالاسم.

## Rollback
كود: overlay نقي، ارجع لنسخ الحزمة اللي قبلها. SMTP/حدود: أعد قيم `--check` المحفوظة قبل التغيير؛ إطفاء Custom SMTP بيرجع لحد 2 إيميل/ساعة فده آخر حل. Kill-switch: شيل env الـpause وredeploy. Turnstile لو اتفعّل غلط: اقفل captcha من Dashboard فورًا.

<!-- redeploy p7 71ba7ff -->
