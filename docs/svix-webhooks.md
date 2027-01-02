# Svix outgoing webhooks

Startup program (Dec 31, 2026): $1,000 credits/month for 12 months,
Free plan capped at 50,000 messages/month. Code never adds a card and
stops sending at the free cap (`src/lib/webhooks/svix.server.ts`).

Setup (dashboard, account mrelgizas@gmail.com):
1. Create an API key in the Svix dashboard.
2. Store it in Supabase `provider_api_keys` with provider `svix`
   (or `SVIX_API_KEY` env fallback). Never commit the value.
3. Set billing alerts in the Svix dashboard (usage thresholds) so
   volume is visible before the program ends. Stay on Free; do not
   add a card.

Events sent today (all from Dodo lifecycle, one Svix application per
Ceyo user, uid = user id): `subscription.activated` and
`subscription.renewed` on settlement, `payment.failed` when a renewal
declines (past_due grace), and `subscription.cancelled` when a dead
subscription ends (payload `effective`: `period_end` or `immediate`).
With no key configured sends are no-ops.
