-- ============================================================================
-- Ceyo morning record (2026-12-12): delivery audit log.
--
-- WHY THIS FILE EXISTS
--   AGENTS.md forbids editing supabase/migrations/ (Lovable manages the DB),
--   so this idempotent script lives in docs/sql/ for the owner to apply
--   through Lovable or the Supabase SQL editor.
--
--   The feature does NOT wait for this file: settings live in
--   bots.look.morningRecord (explicit opt-in from the bot profile), and
--   once-per-local-day idempotency is the deterministic chat message id
--   (user+bot+local date). Code writes this audit table fail-soft — before
--   applying, the write is a logged no-op and delivery still works.
--   Applying it needs NO code change and gives a queryable delivery /
--   failure / TTS-cost history.
--
-- HOW TO APPLY
--   1. Run this whole file once in the Supabase SQL editor (idempotent).
--   2. Run the VERIFY section at the bottom; expected results are noted.
-- ============================================================================

begin;

create table if not exists public.morning_record_deliveries (
  id uuid primary key default gen_random_uuid(),
  -- morning:<user>:<bot>:<local-date>[:test] — one row per local day.
  idempotency_key text not null unique,
  user_id uuid not null,
  bot_id uuid not null,
  local_date date not null,
  status text not null check (status in ('ready', 'text_only', 'failed', 'skipped')),
  message_id uuid,
  attempts integer not null default 1,
  tts_chars integer,
  duration_seconds double precision,
  error text,
  notes jsonb not null default '[]'::jsonb,
  test boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists morning_record_deliveries_user_date_idx
  on public.morning_record_deliveries (user_id, local_date desc);
create index if not exists morning_record_deliveries_bot_date_idx
  on public.morning_record_deliveries (bot_id, local_date desc);

-- Scheduler scan: only explicitly-enabled bots. Partial expression index
-- over bots.look so the tick never scans every bot. Guarded: skipped with
-- a NOTICE if bots/look are absent in this environment.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'bots' and column_name = 'look'
  ) then
    execute 'create index if not exists bots_morning_enabled_idx
             on public.bots ((look -> ''morningRecord'' ->> ''enabled''))
             where (look -> ''morningRecord'' ->> ''enabled'') = ''true''';
  else
    raise notice 'bots.look absent — skipping bots_morning_enabled_idx';
  end if;
end $$;

-- Owner can read own delivery history; writes are service-role only
-- (the scheduler). No insert/update/delete policy for authenticated.
alter table public.morning_record_deliveries enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'morning_record_deliveries'
      and policyname = 'morning_record_deliveries_owner_select'
  ) then
    create policy morning_record_deliveries_owner_select
      on public.morning_record_deliveries
      for select
      to authenticated
      using (user_id = auth.uid());
  end if;
end $$;

commit;

-- ============================================================================
-- VERIFY (run after applying; read-only)
-- ============================================================================
-- 1. Table + RLS present. Expected: one row, rls_enabled = true.
-- select relname, relrowsecurity as rls_enabled
-- from pg_class where relname = 'morning_record_deliveries';
--
-- 2. Policies. Expected: exactly one SELECT policy for authenticated.
-- select policyname, cmd, roles from pg_policies
-- where tablename = 'morning_record_deliveries';
--
-- 3. Indexes. Expected: user_date, bot_date (+ bots_morning_enabled_idx
--    when bots.look exists).
-- select indexname from pg_indexes
-- where tablename in ('morning_record_deliveries', 'bots')
--   and indexname like '%morning%';
--
-- 4. Delivery history / cost sanity (after a day of real use).
-- select local_date, status, count(*), sum(tts_chars) as tts_chars
-- from public.morning_record_deliveries
-- group by local_date, status order by local_date desc limit 20;
--
-- 5. No duplicate local days per bot (idempotency proof). Expected: 0 rows.
-- select user_id, bot_id, local_date, test, count(*)
-- from public.morning_record_deliveries
-- group by user_id, bot_id, local_date, test having count(*) > 1;

-- ============================================================================
-- ROLLBACK (manual; the feature keeps working without the audit table —
-- settings in bots.look and message-id idempotency are unaffected)
-- ============================================================================
-- begin;
-- drop policy if exists morning_record_deliveries_owner_select
--   on public.morning_record_deliveries;
-- drop table if exists public.morning_record_deliveries;
-- drop index if exists public.bots_morning_enabled_idx;
-- commit;
