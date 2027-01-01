## Homepage CTA free/no card — Jan 1, 2027
- [x] Home Start button now reads "Start free, no card" (Arabic: ابدأ مجانًا من غير بطاقة) and still opens signup directly; invite/pricing/country/SEO copy untouched.
- [ ] Publish to production, then live-verify the ceyo.si homepage button label and signup link.

## Egypt region hotfix — Dec 29, 2026
- [x] Restore pre-#58 Egypt region charging and display after Vercel overwrote visitor country headers on ceyo.si.
- [ ] Confirm live ceyo.si / web.ceyo.si / app.ceyo.si Egyptian visitors see EGP and Vodafone Cash after this hotfix deploys.

## Launch batch — Dec 29, 2026
- [x] Remove leftover patch/extract/empty-deploy workflows; keep routines, publish-guard, frozen SEO.
- [x] Skip unneeded Vercel preview builds and the duplicate cosmic-momentum-compass project without blocking ceyo production.
- [x] Trust platform country for charged Egypt pricing; keep manual Global opt-out.
- [x] Docs links, signed-in auth redirect, CAPI settle hook, Arabic fonts, landing cookie gray-band.
- [x] Sarvam primary LLM via platform `provider_api_keys` (`provider = sarvam`) or `SARVAM_API_KEY`, with existing providers as fallback.
- [ ] Store the Sarvam key in Supabase `provider_api_keys` (`provider = sarvam`) or via the Telegram key bot `/add_sarvam`. No Vercel env change is required.
- [ ] Disconnect or ignore Git builds on Vercel project cosmic-momentum-compass if ignoreCommand is not enough.
- [ ] Confirm P13 is live on ceyo.si after the next successful production deploy.

## Frontend/UX/pricing/marketing audit — Dec 22, 2026
- [x] Desktop/tablet auth extras, tablet right-panel blank fix, honest inspector placeholder, paywall differentiation + claim cleanup, cookie reopen/reject-reload, landing/legal/company/compare/guides/countries skip links, footer legal links, noindex 404s, download labels, country per-tier features + trial copy.
- [ ] Publish with the unified package, then live-verify: exe/apk downloads, X handle, trial start/cancel, cookie consent in a real browser, phone/tablet/desktop visuals, SEO indexing/OG.

## Review loop — Dec 22, 2026 late evening
- [x] Round 1 agent/privacy fixes: hosted-bot memory removal + rate cap, keyless opt-in, provider timeout floor/408, routine retry/cap/dedupe, background/morning fairness, transcript deep-redaction, generic completion notices, scoped cancel, account prefix deletion, fact-extraction sensitive categories.
- [x] Round 2 auth/payments/API/public fixes: developer gateway quota/rate/caps + honest video 501, side-endpoint usage charging, Egypt header trust, pairing limits, relay Origin/streaming, observability path templates, robots AI disallows, llms/cookies truth, Play renewal period key, checkout in-flight/poll cap.
- [x] Prepared docs/sql/20261222-review-loop-hardening.sql (API-key guard, gift anti-hoarding/no-downgrade, rate-limit RPC if missing) — NOT applied.
- [ ] Publish one unified package last, apply hardening SQL, live-verify chat/OTP/redemption/payment/device/consent, decide Plus-vs-Free limits; only then small free-code wave.

## Morning record — daily voice note (2026-12-12)
- [x] Explicit opt-in only in bot profile Scheduled tab (MorningRecordCard replaces the "Soon" placeholder): editable local time + time zone, per-source choice (calendar/tasks/email/news/weather+city), calendar/email disabled in UI when no connected account, easy off, send-a-test-now (once/day), last delivery/failure shown. Settings in bots.look.morningRecord via owner-verified /api/bot-profile; never enabled = never sends.
- [x] Scheduling on the existing signed scheduler tick (morning task in ceyo-routines): once per local day via deterministic message id (user+bot+local date), claim-first insert, 8h late window then skip, bounded retries, time-zone/time changes re-derive the local date without duplicates.
- [x] Real permitted sources only: agent_jobs + today's routines; calendar/email via Composio only when ACTIVE + read/background Allow + bot allowlist (Ask/Deny/not-connected = honest note, never invented, no dawn approval card); weather open-meteo + news Google News RSS opt-in. Empty day = short honest record. Friend style in the user's language, plain text summary under the player.
- [x] Voice in the bot's own voice via existing LiveKit TTS (resolveCallVoice), one usage debit per record, TTS chars/duration measured, WAV stored privately in agent-artifacts and streamed owner-only via /api/morning-record-audio; TTS failure or CEYO_FLAG_VOICE off still delivers text with a clear note + bounded in-place voice retry + live-listen retry in chat. Push on delivery.
- [x] Audit SQL docs/sql/20261212-morning-record.sql (morning_record_deliveries, owner RLS, enabled-bots index, VERIFY + rollback), fail-soft before applying — the feature does not wait for it.
- [x] Simulated acceptance 22/22 (enable near time = one correct record, restart no duplicate, off prevents next day, not enabled = nothing, disconnected source not invented, TTS failure delivers text), profile 20/20, related wide 328/328, tsc/build clean, mobile screenshot ~/workspace/your_files/ceyo-morning-record.png from real components.
- [ ] Publish, optionally apply the audit SQL, live-verify: enable from bot profile, send test and listen, a real morning delivery, calendar/email with a genuinely connected account.

## Phase 7 — speed & scale, no spend (2026-12-12)
- [x] Bundle split measured from real builds: AgentHubPage 612.18kB (gzip 183.93) -> 202.12kB (gzip 64.05), -67%. BotProfilePage 24.73kB, People 54.20kB, HubPanels 21.46kB, WelcomeTour 16.31kB are lazy (lazyWithRetry); idle preload for profile+panels only, hover/focus preload on the create button. Chat + home list unchanged.
- [x] CSS: main bundle 592.55kB (gzip 102.96) -> 593.19kB (gzip 103.13); +0.64kB is the mobile blur cap (glass/pink design kept, backdrop blur capped at 10px on coarse-pointer <=820px in perf-tier.css). Moving deferred.css out of the critical bundle deferred: cascade-order risk without visual QA.
- [x] SQL docs/sql/20261212-scale-phase7.sql (idempotent + VERIFY + rollback; each index NOTICE-skips if table/columns absent): 24 genuinely missing indexes (messages conversation/user, conversations owner/bot/recent, bots/groups/members, routines due/user/conversation, jobs bot/user/updated, action_requests, team items/tasks, browser user+bot, people, documents, bot_skills) with no duplicates of phase 0-6 indexes, plus slo_events with owner RLS.
- [x] Pagination/columns: caps on bots/groups/routines/reactions/skills/documents/channel identities/steering/background+voice message polls; owner filter on the background-job poll; bot_groups list selects named columns instead of *.
- [x] Realtime narrowed: agent_routines + workspace_members owner-filtered; debounced refetch (people list, routines, workspaces); notifier poll only when realtime is down + 5-min safety sweep; chat job poll adaptive 10s->60s idle; HubChat job indicator 8s running / 30s idle / never hidden; people slow catch-up only when the socket is down.
- [x] Server kill switches, default ON, fail-soft (featureFlags.ts): CEYO_FLAG_VOICE / CEYO_FLAG_BACKGROUND_TASKS / CEYO_FLAG_TEAM_DELEGATION / CEYO_FLAG_MEMORY_EXTRACT / CEYO_FLAG_CARDS. Only explicit off values disable; behavior stays honest (voice 503 plain text, background/delegation return a do-it-live note, memory extraction skipped, cards plain-text instruction).
- [x] SLO recording fail-soft into slo_events (no content/secrets): chat_first_reply, call_start, send_failed; thresholds documented in slo.ts + dashboard/alert SQL in the phase-7 file. No paid service.
- [x] Controlled-failure tests (simulated): missing/down/429 DB never breaks or blocks SLO recording, realtime bursts coalesce, poll backoff caps. phase7 tests 7/7, related 80/80, tsc/build clean.
- [ ] Apply Phase 7 SQL, publish, live-measure: home/chat open time on phone, slo_events p95 first-reply + call-start after a day of real use; watch Supabase (connections/rows) and LiveKit (minutes) limits before considering any paid upgrade — none now.

## Phase 6 — bot profile page (2026-12-12)
- [x] New BotProfilePage (bot only; group keeps ProfilePanel): close top-left / share top-right physical corners, big avatar + edit pencil, name once, derived live status (working/thinking/available from real agent_jobs + pending approvals, never claimed), capsule 5-icon tabs (Activity/Approvals/Browser/Scheduled/Identity, >=44px, ar/en aria labels, RTL/LTR, pink #ec4899, no blue).
- [x] Activity timeline (Today/Yesterday/Earlier) from agent_jobs + team_task_items + bot task-update messages, this bot only (legacy null-bot jobs only for primary); honest empty state; per-source fail-soft with a retry note.
- [x] Approvals via safe server projection POST /api/bot-profile (botProfile.server.ts): agent_action_requests read server-side, payload/result never reach the browser, another bot's request dropped even in a shared conversation; same route reads/toggles automatic memory (app_metadata.memory_auto_extract).
- [x] Browser tasks: real visits recorded fail-soft by the browser tool (browserTasks.server.ts, navigate/login/show_user per host, running->completed/failed) into agent_browser_tasks (docs/sql/20261212-bot-profile-phase6.sql, idempotent + VERIFY + rollback); before applying, live session only (projected server-side, no session URLs) or honest empty; no thumbnails; + starts a new chat/task.
- [x] Scheduled: real agent_routines for this bot's conversations (time/recurrence ar+en/state/expand arrow/guarded pause-resume), morning-record placeholder reserved but not active.
- [x] Identity: wide Edit, SOUL + MEMORY colored cards (ACCESS WITH CARE, real last-updated dates), SOUL shows this bot's persona only inside its view, MEMORY embeds MemoryBank (edit/delete + auto-extract toggle) and SkillsList with no extra button; library/computer/notifications/make-primary/delete preserved. Share = visual identity card (name/avatar/public description) share/copy, never instructions/memory/id.
- [x] Verification: phase-6 tests 23/23, related wide 131/131, tsc/build clean, 46 mobile screenshots 390x844 in ~/workspace/your_files/ceyo-phase6-*.png (every tab full/empty x ar/en x dark/light + SOUL/MEMORY/share) from real components with preview-only data.
- [ ] Apply Phase 6 SQL, publish, live-test: profile of a bot actually working, pending approval appears, a browser visit is recorded, pause a routine, toggle automatic memory, share card on phone.

## Phase 5 — bots & groups linked (2026-12-12)
- [x] Team task entity: team_tasks + team_task_items (status/plan/items/results/ONE shared step budget) in docs/sql/20261212-team-phase5.sql (idempotent + VERIFY + rollback, fail-soft in-memory before applying); coordinator updates in the same chat (started/half, deterministic ids, no push), final honest done/not-done report with measured steps.
- [x] Parallel async delegation: delegate_to_bot tasks[] runs slices in parallel (concurrency 3, shared budget 96 steps, depth 1), results collected for synthesis, a member failure never kills or is hidden from the team, idempotency key per delegation (saved conversation/result reused on retry, group contribution deduped).
- [x] Group work division instead of everyone answering: coordinator routing (teamWork.planGroupTurn) — greeting = coordinator alone, chat = coordinator + relevant members (cap 3, rotation, skipped members carry a reason), work = every member (5-8 included) gets a slice in parallel and the coordinator synthesizes. Ghost coordinator fixed in code: coordinator is a real member everywhere (create_team/create_bot_group/UI saveGroup/makeGroup; legacy ghosts fall back to first member and migrate on re-save; SQL VERIFY lists leftovers). PASS filtered server-side, never shown. Prompt matches execution.
- [x] Member memory/skills reach each member (own bank + shared + own bot_skills) plus shared group memory (bot_group_memories, owner+group scoped, fail-soft); private banks never cross members/users (asserted by filter tests).
- [x] People groups: need-based replies (greeting 1 voice, question <=2, everyone <=3, plain chat none, @mention exact), PASS filtered, deterministic reply ids (repeat request = deduped, no duplicate replies), privacy channel closed (no computer/files/connectors/browser tools, private-data asks redirected to one-to-one, prompt forbids revealing private data/instructions), owner/admin roles untouched.
- [x] Group call in turn, each bot in its own voice: call button in bot-group chat, dispatch carries group identity + every member's resolved voice, sentences tagged by speaker, worker speaks sequentially switching TTS per member, barge-in interrupts and drops the queue, text/cards land in the group chat, 1 concurrent call + 30-min cap + metering unchanged, room always closed. Simulation-tested; live hearing test pending.
- [x] Free-limit hole closed: counted check for EVERY bot in the batch (a whole team can no longer slip past a single-slot check) + create_bots_guarded SQL RPC (advisory lock + count + insert atomically; UI and tools use it, fail-soft fallback, limit refusal final).
- [x] Bot-level connector allowlist (bots.look.connectorAllowlist, set via assign_bot_role) enforced in find_integration_tools + request_integration_action on top of user Allow/Ask/Deny; absent = unrestricted, empty = none, malformed = fail-soft.
- [ ] Apply Phase 5 SQL (after 0/1; any order vs 2/3/4), run VERIFY (incl. ghost-coordinator list), redeploy app + LiveKit worker, publish, live-test: team task in a group, greeting in group + people group, member failure honesty, group call voices in turn + barge-in (Hamza listens), free user creating a team is refused.

## Phase 4 — voice linked to chat + all-language voices (2026-12-12)
- [x] Server-verified call identity: client sends ids only (botId/conversationId/groupId); /api/livekit-call verifies ownership/membership, ignores client persona/voice/language, mints a 30-minute token, enforces 1 concurrent call/user and a 30-minute call cap, and dispatches identity-only metadata (v2) to the worker.
- [x] Signed voice-turn endpoint (/api/voice-turn, HMAC; secret CEYO_VOICE_TURN_SECRET or derived from LIVEKIT_API_SECRET): each spoken turn is saved in the same conversation and runs the shared chat-turn builder (chatTurn.server.ts, extracted from ceyo-chat with no chat behavior change) — same bot/persona/memory/context/Meta+fallback/search/cards/images/connectors with Allow/Ask/Deny/desktop approvals/files/background tasks. Worker streams cleaned sentences back; barge-in cancels the request (server turn still completes into chat). Inference-LLM fallback only when the endpoint is unreachable, with honest no-tools instructions.
- [x] Call transcript lives in chat during and after the call (greeting, user turns, assistant replies, tool cards); starting from a chat continues its context; sensitive approval/payment = chat card + one short spoken line; important task updates spoken briefly + ceyo-task-updates packet + chat message.
- [x] Fast start: livekit chunk + voice catalogue preloaded at idle when chat opens (577KB chunk / ~151KB gzip), catalogue cached in localStorage, stored voice instant, token/language checks parallel, mic prepared in parallel with the token, ready-made spoken greeting in the user's language (no LLM), track-subscribed event instead of polling.
- [x] All-language voices: TTS cartesia/sonic-3.6 (verified in installed SDK + LiveKit docs), native catalogue voices for all 26 product languages (Arabic Maryam default, Huda/Nour/Youssef/Omar; fa/sw honestly via inworld/inworld-tts-2 — no native Cartesia voice exists), never another language's voice, speech text cleaned (links/markdown/lists/code/emoji not spoken), sentence streaming.
- [x] Metering: voice_call_sessions (docs/sql/20261212-voice-phase4.sql, idempotent + VERIFY + rollback, fail-soft until applied) records minutes/turns/tts chars/stt seconds + estimated cost; voice failure never breaks chat. Group groundwork: groupId + member/coordinator verification + sequential member turns server-side; group call button/behavior is Phase 5.
- [ ] Apply Phase 4 SQL, redeploy the LiveKit agent worker (docs/livekit-voice-migration.md Phase 4 section), publish, live-test: call from a chat, ask for a search/card by voice, check it lands in chat; barge-in; Arabic Maryam voice quality (Hamza listens); approval card by voice; 30-minute cap; second concurrent call rejected.

## Phase 3 — stability & UX (2026-12-12)
- [x] LiveKit room always cleaned up on any failure (token/connect/mic/agent-join/server-drop/abort/timeout): mic + remote tracks stopped, audio element removed, timers/listeners cleared, late socket hung up; reconnecting phase + instant connecting status in the call bubble.
- [x] Network deadlines on sensitive chat/call requests + stream stall watchdog surfaced as reconnecting with an Arabic message and safe retry (retryReply re-attaches/reclaims, never a new user message or duplicate run; server refuses a second run while a reply is live).
- [x] Failed sends stay visible with retry under the same client id (idempotent, duplicate-key recovered) — bot chat, people chat, and the very first message.
- [x] Offline/reconnecting indicator with automatic resume on reconnect (chat stream + people Realtime catch-up).
- [x] Working stop button in the composer (was not rendered), double-tap safe, confirms stopping state.
- [x] Long-chat render window (60 bubbles, older on scroll/button, scroll position preserved) + per-frame stream coalescing; 150-message render measured in tests.
- [x] Double-tap guards on send/call/stop/pin/suggestions/people send+change.
- [x] Bot name removed above bubbles (groups: light label only on speaker change), including transcribed voice replies.
- [x] Pink user bubble (#db2777, 4.6:1; #ec4899 send/accent) dark+light; saved blue accent (telegram/blue) dropped and never applied; Telegram-blue setting removed.
- [x] Empty chat with tappable starters; quiet dismissible 80% usage note from real usage data only.
- [x] Edit/delete own messages in bot chat (delete confirm, tombstone, later context uses edited text and skips deleted; people already had it) + Phase 3 SQL RPCs in docs/sql/20261212-chat-stability-phase3.sql, fail-soft before applying.
- [x] Working mark from send to completion/failure/stop with the current step, no thinking dots; composer order fixed in RTL (+ left, mic/call right, send replaces call while typing).
- [ ] Apply Phase 0/1 + 2 + 3 SQL, publish, live-test on phone: network cut during send and call (no lost message, no hot mic), stop a long reply, edit/delete, 150-message chat scroll.

## Phase 2 — task reliability (2026-12-12)
- [x] Durable registry: server-side action detection (taskReliability.ts) registers every action ask in agent_jobs before the model runs — chat, group, Telegram, X (taskRegistry.server.ts); quick asks get no extra bot messages. Fail-soft: legacy tracked/tracked_waiting statuses with no schema; honest skip+log when Phase 0/1 is applied but Phase 2 is not. Voice/hosted-Telegram registration waits on owner/conversation identity (voice phase); the completion gate already covers their loops.
- [x] Bot updates in the same chat: queued / started (delayed or queued jobs) / real milestones only (plan item done or 50-step bucket) / waiting / failed / cancelled, deterministic message ids, push only for waiting/failed/finished. Voice packet contract ready (ceyo-task-updates topic, client surfaces it in chat, worker sender helper); live wiring needs dispatch identity.
- [x] Completion gate: tool ledger carried in the slice checkpoint; an evidence-free "done" claim is held, nudged once, then replaced with an honest note; hidden partial failure appends the ledger done/not-done report; budget/deadline endings deliver the ledger report as failed, never a hang or fake completion.
- [x] Explicit failure everywhere (sliced terminal, legacy, chat + push, Telegram, X): plain reason, no raw codes, retry/alternative offer. waiting_user resumes on reply / cancels on "الغيها" deterministically before the model; unknown-effect pauses resume only on explicit "كمل"; sensitive approvals stay cards. Printed ask_user inside a slice now pauses waiting_user.
- [x] Second task queues (urgent priority, then FIFO; claim guard; auto-promotion when the head finishes/cancels/fails) instead of being swallowed; cancellation confirms in chat and frees the queue; expired-lease cancel requests win over resume.
- [x] Phase 2 SQL prepared (idempotent, outside migrations): docs/sql/20261212-task-reliability-phase2.sql — kind/source/priority/progress/tool_log/waiting_detail/last_update_at, legacy tracked backfill, indexes, VERIFY, rollback. Apply AFTER the Phase 0/1 file.
- [ ] Apply Phase 0/1 + Phase 2 SQL, run VERIFY probes, restart/redeploy, live-test on phone: long task updates, explicit failure, queue + promotion, waiting resume/cancel, slice kill/resume with one side effect.

## Phases 0+1 — task slices schema, memory, style, single reply (2026-12-12)
- [x] Phase 0 SQL prepared (idempotent, outside supabase/migrations): docs/sql/20261212-task-slices-agent-plans.sql — agent_jobs slice columns, agent_job_effects, agent_plans, conversations.context_summary(+at), agent_memories.source(+conversation), indexes, owner RLS, verify probes (group coordinator membership, usage limits, RLS), safe rollback. Code fail-soft + logs missing schema (backgroundJobs probe, agentPlans).
- [ ] Apply the Phase 0/1 SQL (Lovable/Supabase SQL editor), run VERIFY probes, restart/redeploy so the schema probe re-runs. NOT applied yet.
- [x] Phase 1 memory: newest+relevance recall (memoryRecall.ts, 40/6000 cap, bot_id scoping) in chat, group members (own bank + own skills), routines, channels, Telegram, delegation; no embeddings provider exists (lexical ranking, documented).
- [x] Phase 1 context: system excluded from the 60k history budget, last 6 turns protected, checkpoint at 16 turns/55k chars persisted on the conversation and reused.
- [x] Phase 1 facts: safe auto-extraction after turns (no secrets, dedupe, source), user stop/resume via chat command + Settings/BotBrain delete.
- [x] Phase 1 style/single reply: friend prompt, server replyClean (theatrics/markup stripped, code/math preserved), printed ask_user → real question card, verification draft never streamed, tool-step text not glued into saved answer, reply language pinned to last real user message, provider/model in messages.metadata.
- [ ] Live verification after SQL apply + publish: 15-turn recall, group member memory isolation, background slice resume, ask_user card on phone.

## AI content reporting — interrupted pass
- [x] Applied owner-only content_reports migration and added shared reporting sheet, translations and HubChat flag.
- [ ] Finish PeopleChat/card coverage, settings/notice link destination, legal updates and tests; credits exhausted.
- [ ] Verify 1.3.1/code 14 release; /root/abuild setup/build scripts unavailable (uploaded kit exists).

# Roadmap — Android 1.3.0

## Current pass — browser login handoff errors
- [x] Treat successful login/show_user cards as a paused turn, not an empty-answer failure; stop subsequent tools and preserve background handoff cards.
- [x] 39 regression tests and automatic build; stream tests verify persisted cards and no session.error, while genuine empty replies remain errors.
- [x] Publication requested on cosmic-momentum-guide.lovable.app; deployment completion is not confirmed by scheduling.
- [ ] Signed-in login/I'm done/readback — blocked by unavailable user-managed app session.

## Current pass — Hyperbrowser disconnect recovery
- [x] Keep new and resumed Hyperbrowser sessions alive after each CDP step.
- [x] 32 regression tests and live Google sign-in disconnect/reconnect check: baseline closed, fixed remained active through two disconnects; temporary sessions stopped.
- [x] Publication requested for cosmic-momentum-guide.lovable.app; deployment completion and signed-in Android flow remain unverified.

## Current pass — Hyperbrowser
- [x] Secure credential configured and owner/bot profile field added.
- [x] Hyperbrowser primary provider with persisted sign-ins and existing live handoff/recovery.
- [x] Multiple Hyperbrowser keys: automatic LRU distribution, confirmed-failure rotation and account-bound saved profiles; owner Telegram intake enabled.
- [x] 30 focused tests and live two-session cookie/local-storage persistence verification; temporary profiles/sessions removed.
- [ ] Signed-in chat login/readback — requires a real app session.

## Current pass — 2026-12-01 (isolated test installation)
- [x] Built and delivered signed `ceyo test` code 15 with package `si.ceyo.app.trial` on the current published host, separate from production.
- [x] Verified actual APK identity, signature, 16KB alignment, host and private-file exclusion; 6 focused web tests + 23 native tests pass. Google Play purchases are not supported by this separate package.
- [ ] Physical-device installation check — requires the user's Android phone; APK package separation verified here.

## Current pass — 2026-12-01 (requested Ceyo test APK + current-site publication)
- [x] Initial publication requested; host returned 200. Final publication requested after saving changes; production domain unchanged.
- [x] Signed ceyo test APK code 14 built for cosmic-momentum-guide.lovable.app; verified downloadable.
- [x] Uploaded signing kit includes Google service account; saved in service-only Vault and wired into verification.
- [x] Six subscriptions + first-month/trial offers verified ACTIVE; six gift products created and verified ACTIVE. Google regional maximums exclude some annual gift markets (Ultra yearly in Egypt); prices unchanged.
- [x] 24 focused web tests + 23 native tests; APK signature/alignment/host/name/private-file exclusion verified.
- [ ] Real-device purchase and license-tester verification — requires an Android device and permitted Google Play tester account; external Supabase session cannot be minted here.
- Google rejected first-two-months (only one paid phase allowed); current first-month fallback retained. Second-month design is not part of this release.


## Current pass — 2026-12-01 (gift cards on Play, paywall look, copy, browser)
- [x] Gift cards and referrals pages use the plans paywall design.
- [x] Copy button in the long-press message menu.
- [x] Bot browser continues in the same window across replies; leases always released.
- [x] Gift card Google Play purchase: web, server verification and Android plugin code written.
- [x] Six one-time products created/activated; new APK compiled, signed and tested. Real-device payment remains unverified.
- [x] Browserbase HTTP 402 blocker bypassed with configured, live-verified Hyperbrowser primary; Browserbase remains an optional standby.

## Current pass — 2026-11-30
- [x] Production release AAB (si.ceyo.app, versionCode 13, app.ceyo.si host, signed); Play products, base plans, 3-day trial and first-month offers verified active via Play API.
- [ ] Owner will publish these web changes to app.ceyo.si later (domain lives in another workspace); until then the store app shows the older site and phone tools/floating assistant cannot reach the new endpoints.
- [x] Transparent system splash; retain steady 3-second home AgentOrb.
- [x] Bounded permitted device photos in +; original URI attachment, Android camera-only tile, unchanged design.
- [x] Wake-up call intent recognizes Arabic/English requests and cancellations; actual scheduling remains the existing authenticated call tool.
- [x] Single active-call notification and Android full-screen grant/settings path with policy tests.
- [x] Center native task entry; add private local voice memo recording/playback from the widget.
- [x] Standalone native assistant entry, encrypted expiring session and authenticated Deepgram audio; reuse owner-bound primary bot and saved voice.
- [x] Rebuilt and signed v11 arm64 APK; signature, alignment, trusted test host and secret-file exclusion verified. Web publication was requested; host responds HTTP 200, private voice endpoint rejects unauthenticated access (401).
- [ ] Real-device gallery permissions, voice audio, lock-screen ringing and task/memo testing — requires an Android phone; sandbox cannot verify these.

Done in first test build: version 1.3.0, animated robot splash, no long-press copy, "Ask Ceyo" text action, icon shortcuts.

- Done: Tools + Market widgets, robot splash, contacts/location permissions, app lock, PiP calls, in-app update/review, predictive back
- Splash: 3s minimum, home-page robot; transparent native icon.

Done also: English notifications, Ceyo chime, reply/like actions.

Still open:
- Home widgets: tasks, voice memo, OCR scan, crypto/market
- Android system actions (alarm, Do Not Disturb), default assistant, PiP call, audio ducking, headset controls
- Biometric lock, offline reading + draft recovery, undo, custom notification sound and channels, inline reply + like
- Predictive back, edge-to-edge, Material You, foldables, download manager, open code files
- In-app updates, in-app review, Play subscriptions + 3-day trial check, AI content report button

## 1.3.0 round 3 (done, untested on device)
- Steady 3s robot splash (superseded native robot by transparent icon in current pass)
- Floating call bubble + background call service, full-screen incoming calls
- Glass widgets with vector icons (Tools, Today checklist, Market, Robot)
- Assistant prompt knows phone features

## Open
- Offline reading and trash bin
- Do Not Disturb (needs special access)
- 3-day trial (needs Play Console setup)
