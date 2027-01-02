# WhatsApp via Keiki — status and setup

Code: `src/lib/channels/whatsapp.server.ts`, route
`/api/whatsapp/keiki`, link page `/link/whatsapp`, schema
`docs/sql/20261213-whatsapp-keiki.sql`. Keiki grant: $500 startup
credits + channels live (verified in dashboard Jan 2, 2027: org Ceyo,
2 WhatsApp channels Live, $519.98 available on Starter).

## Verified Jan 2, 2027

- Push endpoint in the Keiki dashboard (agent -> Developers ->
  Connection -> Push) pointed at an old Lovable host
  (`cosmic-momentum-compass.lovable.app`); corrected to
  `https://app.ceyo.si/api/whatsapp/keiki` and saved. Connection shows
  Connected; signing secret was already Configured and was NOT rotated.
- Runtime set to "Bring your own agent" (external harness); last turn
  completed 18 days before the check (the December integration test).
- Production tables exist: `whatsapp_links` and `channel_deliveries`
  answer permission-denied to anon (42501, same as `profiles`), so the
  SQL was applied in Supabase.
- Production route is live on both `app.ceyo.si` and `ceyo.si` and
  fail-closed: an unsigned POST returns 401, proving
  `KEIKI_WEBHOOK_SECRET` is configured in prod (pool or env).

## Remaining owner steps

1. Meta: finish linking a WhatsApp Business number in a portfolio
   Hamza controls (the Egyptian number was rejected as belonging to an
   unmanaged portfolio; the US number in the Megsy AI portfolio is the
   documented fallback). Nothing on Keiki or Ceyo can substitute.
2. Keiki dashboard -> Developers -> Connection -> "Add API key", then
   store the key by NAME only in Supabase `provider_api_keys`
   (`KEIKI_API_KEY` -> provider `keiki`). Turn-scoped replies already
   work without it; the API key covers out-of-turn sends (the welcome
   message after linking and the fallback send path).
3. End-to-end test: message the linked number, open the reply's link
   code at `/link/whatsapp` while signed in, confirm the phone binds
   to the account + primary bot, then send a real question and expect
   the Ceyo agent reply.
