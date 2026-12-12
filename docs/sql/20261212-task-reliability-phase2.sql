-- ============================================================================
-- Ceyo Phase 2 schema (2026-12-12) — task reliability
-- Durable registry for every detected action request (tracked inline work
-- vs background jobs), queue priority, internal progress + tool ledger.
--
-- WHY THIS FILE EXISTS
--   AGENTS.md forbids editing supabase/migrations/ (Lovable manages the DB),
--   so this idempotent script lives in docs/sql/ for the main agent / owner
--   to apply through Lovable or the Supabase SQL editor, AFTER
--   docs/sql/20261212-task-slices-agent-plans.sql (Phase 0/1).
--
-- CODE BEHAVIOUR UNTIL APPLIED (fail-soft, honest)
--   - No schema at all: tracked tasks register with legacy columns only
--     (status 'tracked' / 'tracked_waiting'); background queueing, bot
--     updates, the completion gate and explicit failures all still work.
--   - Phase 0/1 applied, Phase 2 not: tracked registration is SKIPPED and
--     logged (the status constraint would reject 'tracked') — the code
--     never claims a record that was not saved. Background jobs keep
--     working; only the inline registry waits for this file.
--   Applying it needs NO code change, only a restart/redeploy so the
--   per-process schema probes re-run.
--
-- HOW TO APPLY
--   1. Apply Phase 0/1 first if it is not applied yet.
--   2. Run this whole file once in the Supabase SQL editor (or hand it to
--      Lovable as the schema request). It is idempotent: safe to re-run.
--   3. Run the VERIFY section at the bottom; every query documents its
--      expected result.
--   4. Restart/redeploy. Server logs should stop printing
--      "phase-2 schema not applied yet".
--
-- ROLLBACK
--   See the commented ROLLBACK section at the very bottom. It drops the
--   new columns (registry progress/tool-log data is lost; tracked rows
--   keep their status and the code returns to legacy fail-soft mode).
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. agent_jobs: registry columns (taskRegistry.server.ts,
--    backgroundJobs.server.ts). Existing columns are untouched.
--    kind:     'background' = sliced queue job the scheduler executes;
--              'tracked'    = inline action record, NEVER executed by a tick.
--    source:   'chat' | 'group' | 'telegram' | 'xchat' | 'voice' | ...
--    priority: queued order (urgent asks first, then FIFO). Default 0.
--    progress: internal phase/milestone bookkeeping (jsonb).
--    tool_log: [{name, status}] ledger the completion gate reads.
--    waiting_detail / last_update_at: why it waits, last bot update time.
-- ----------------------------------------------------------------------------
alter table public.agent_jobs add column if not exists kind text not null default 'background';
alter table public.agent_jobs add column if not exists source text;
alter table public.agent_jobs add column if not exists priority integer not null default 0;
alter table public.agent_jobs add column if not exists progress jsonb;
alter table public.agent_jobs add column if not exists tool_log jsonb;
alter table public.agent_jobs add column if not exists waiting_detail text;
alter table public.agent_jobs add column if not exists last_update_at timestamptz;

-- Backfill legacy tracked rows written before this schema landed.
update public.agent_jobs set kind = 'tracked' where status in ('tracked', 'tracked_waiting');
update public.agent_jobs set status = 'running' where status = 'tracked';
update public.agent_jobs set status = 'waiting_user' where status = 'tracked_waiting';

-- Kind vocabulary. NOT VALID so pre-existing rows never block the apply.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'agent_jobs_kind_check') then
    alter table public.agent_jobs
      add constraint agent_jobs_kind_check
      check (kind in ('background', 'tracked'))
      not valid;
  end if;
end $$;

-- Queue order for the scheduler tick + one-head-per-user checks, and
-- registry lookups per conversation.
create index if not exists agent_jobs_queue_idx
  on public.agent_jobs (status, priority desc, created_at)
  where status = 'queued';
create index if not exists agent_jobs_user_kind_active_idx
  on public.agent_jobs (user_id, kind, status)
  where status in ('queued', 'running', 'waiting_user');
create index if not exists agent_jobs_conversation_idx
  on public.agent_jobs (conversation_id, created_at desc);

commit;

-- ============================================================================
-- VERIFY (run after applying; read-only probes)
-- ============================================================================

-- V1. Phase 2 columns exist. Expected: 7 rows.
select table_name, column_name, data_type
from information_schema.columns
where table_schema = 'public' and table_name = 'agent_jobs'
  and column_name in ('kind', 'source', 'priority', 'progress', 'tool_log',
                      'waiting_detail', 'last_update_at')
order by column_name;

-- V2. No legacy tracked statuses remain after backfill. Expected: 0 rows.
select id, status from public.agent_jobs
where status in ('tracked', 'tracked_waiting');

-- V3. Kinds are only background/tracked. Expected: at most those two rows.
select kind, count(*) as rows from public.agent_jobs group by kind order by kind;

-- V4. One RUNNING background job per user (code invariant; queued/waiting
--     behind it are fine). Expected: 0 rows.
select user_id, count(*) as running_jobs
from public.agent_jobs
where kind = 'background' and status = 'running'
group by user_id
having count(*) > 1;

-- V5. Tracked records are never queued for the scheduler. Expected: 0.
select count(*) as tracked_queued
from public.agent_jobs
where kind = 'tracked' and status = 'queued';

-- V6. RLS still on for agent_jobs (owner policies pre-exist from Lovable;
--     the service-role worker bypasses RLS). Expected: rowsecurity = true.
select tablename, rowsecurity from pg_tables
where schemaname = 'public' and tablename = 'agent_jobs';

-- ============================================================================
-- ROLLBACK (DELIBERATE ONLY — uncomment and run as one block)
-- Drops Phase 2 columns. Registry progress/tool-log data is lost; the app
-- detects the missing schema and returns to legacy fail-soft mode.
-- ============================================================================
-- begin;
-- alter table public.agent_jobs drop constraint if exists agent_jobs_kind_check;
-- drop index if exists public.agent_jobs_queue_idx;
-- drop index if exists public.agent_jobs_user_kind_active_idx;
-- drop index if exists public.agent_jobs_conversation_idx;
-- alter table public.agent_jobs
--   drop column if exists kind,
--   drop column if exists source,
--   drop column if exists priority,
--   drop column if exists progress,
--   drop column if exists tool_log,
--   drop column if exists waiting_detail,
--   drop column if exists last_update_at;
-- commit;
