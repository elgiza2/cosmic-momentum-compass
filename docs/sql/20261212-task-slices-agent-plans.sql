-- ============================================================================
-- Ceyo Phase 0 + Phase 1 schema (2026-12-12)
-- Task slices (agent_jobs checkpoint/lease/effects), persistent agent plans,
-- conversation context checkpoint, and memory provenance.
--
-- WHY THIS FILE EXISTS
--   AGENTS.md forbids editing supabase/migrations/ (Lovable manages the DB),
--   so this idempotent script lives in docs/sql/ for the main agent / owner
--   to apply through Lovable or the Supabase SQL editor. The code already
--   probes for this schema and runs fail-soft (legacy single-run jobs,
--   in-memory plans, no persisted summary) until it is applied — applying
--   it needs NO code change, only a restart/redeploy so the per-process
--   schema probe re-runs.
--
-- HOW TO APPLY
--   1. Back up / note the current schema (Supabase dashboard → Database).
--   2. Run this whole file once in the Supabase SQL editor (or hand it to
--      Lovable as the schema request). It is idempotent: safe to re-run.
--   3. Run the VERIFY section at the bottom; every query documents its
--      expected result.
--   4. Restart/redeploy the app so backgroundSlicingReady() re-probes.
--      Server logs should stop printing "task-slice schema not applied yet".
--
-- ROLLBACK
--   See the commented ROLLBACK section at the very bottom. It drops the new
--   tables/columns (checkpoint + plan + summary data is lost; jobs fall
--   back to legacy mode automatically). Only run it deliberately.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. agent_jobs: task-slice columns (backgroundJobs.server.ts)
--    Existing columns (id, user_id, bot_id, conversation_id, goal, status,
--    system_prompt, cursor_at, result, error, event_id, created_at,
--    updated_at) are untouched.
-- ----------------------------------------------------------------------------
alter table public.agent_jobs add column if not exists checkpoint jsonb;
alter table public.agent_jobs add column if not exists lease_until timestamptz;
alter table public.agent_jobs add column if not exists next_run_at timestamptz;
alter table public.agent_jobs add column if not exists steps_used integer not null default 0;
alter table public.agent_jobs add column if not exists budget_steps integer not null default 200;
alter table public.agent_jobs add column if not exists deadline_at timestamptz;
alter table public.agent_jobs add column if not exists notify_call boolean not null default false;
alter table public.agent_jobs add column if not exists notified_at timestamptz;
alter table public.agent_jobs add column if not exists attempts integer not null default 0;
alter table public.agent_jobs add column if not exists cancel_requested_at timestamptz;

-- Status vocabulary used by the code. NOT VALID so pre-existing rows with a
-- legacy status never block the apply; validate later once data is clean:
--   alter table public.agent_jobs validate constraint agent_jobs_status_check;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'agent_jobs_status_check') then
    alter table public.agent_jobs
      add constraint agent_jobs_status_check
      check (status in ('queued','running','waiting_user','completed','cancelled','failed'))
      not valid;
  end if;
end $$;

create index if not exists agent_jobs_due_idx
  on public.agent_jobs (status, next_run_at) where status = 'queued';
create index if not exists agent_jobs_lease_idx
  on public.agent_jobs (lease_until) where status = 'running';
create index if not exists agent_jobs_user_active_idx
  on public.agent_jobs (user_id, status)
  where status in ('queued','running','waiting_user');

-- ----------------------------------------------------------------------------
-- 2. agent_job_effects: effect ledger so a resumed slice never repeats an
--    external action. status: started -> done; 'acknowledged' = user reviewed
--    an unknown outcome and resumed; anything else reads as unknown.
-- ----------------------------------------------------------------------------
create table if not exists public.agent_job_effects (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.agent_jobs(id) on delete cascade,
  fingerprint text not null,
  tool_name text not null,
  status text not null default 'started'
    check (status in ('started','done','acknowledged')),
  result text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (job_id, fingerprint)
);
create index if not exists agent_job_effects_job_idx
  on public.agent_job_effects (job_id, status);

alter table public.agent_job_effects enable row level security;
-- Owner-only through the parent job. The service-role worker bypasses RLS;
-- these policies govern any direct authenticated access.
drop policy if exists agent_job_effects_owner_all on public.agent_job_effects;
create policy agent_job_effects_owner_all on public.agent_job_effects
  for all to authenticated
  using (exists (select 1 from public.agent_jobs j
                 where j.id = job_id and j.user_id = auth.uid()))
  with check (exists (select 1 from public.agent_jobs j
                      where j.id = job_id and j.user_id = auth.uid()));

-- ----------------------------------------------------------------------------
-- 3. agent_plans: persistent per-conversation plan (agentPlans.server.ts).
--    Upsert conflict target is (user_id, conversation_id) — the unique
--    constraint below is REQUIRED by the code.
-- ----------------------------------------------------------------------------
create table if not exists public.agent_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  bot_id uuid references public.bots(id) on delete set null,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  steps jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, conversation_id)
);
create index if not exists agent_plans_user_idx
  on public.agent_plans (user_id, updated_at desc);

alter table public.agent_plans enable row level security;
drop policy if exists agent_plans_owner_all on public.agent_plans;
create policy agent_plans_owner_all on public.agent_plans
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 4. conversations: persisted context checkpoint summary (Phase 1).
--    context_summary_at marks when the summary was saved; the chat loads
--    only messages after it, so the summary is reused, not regenerated.
-- ----------------------------------------------------------------------------
alter table public.conversations add column if not exists context_summary text;
alter table public.conversations add column if not exists context_summary_at timestamptz;

-- ----------------------------------------------------------------------------
-- 5. agent_memories: provenance for auto-extracted facts (Phase 1) plus the
--    recall index (owner + bot scope, newest first).
--    source: 'auto_extract' | 'user' | 'tool' | null (legacy rows).
-- ----------------------------------------------------------------------------
alter table public.agent_memories add column if not exists source text;
alter table public.agent_memories
  add column if not exists source_conversation_id uuid
  references public.conversations(id) on delete set null;
create index if not exists agent_memories_recall_idx
  on public.agent_memories (user_id, bot_id, created_at desc);
-- Non-unique dedupe helper (existing duplicates must not block the apply;
-- the code dedupes on normalized content before inserting).
create index if not exists agent_memories_dedupe_idx
  on public.agent_memories (user_id, lower(content));

commit;

-- ============================================================================
-- VERIFY (run after applying; read-only probes)
-- ============================================================================

-- V1. Slice + plan + checkpoint + memory columns exist.
-- Expected: 15 rows.
select table_name, column_name, data_type
from information_schema.columns
where table_schema = 'public'
  and (table_name, column_name) in (
    ('agent_jobs','checkpoint'), ('agent_jobs','lease_until'),
    ('agent_jobs','next_run_at'), ('agent_jobs','steps_used'),
    ('agent_jobs','budget_steps'), ('agent_jobs','deadline_at'),
    ('agent_jobs','notify_call'), ('agent_jobs','notified_at'),
    ('agent_jobs','attempts'), ('agent_jobs','cancel_requested_at'),
    ('conversations','context_summary'), ('conversations','context_summary_at'),
    ('agent_memories','source'), ('agent_memories','source_conversation_id'),
    ('agent_plans','steps')
  )
order by table_name, column_name;

-- V2. New tables exist with RLS enabled.
-- Expected: agent_job_effects and agent_plans, rowsecurity = true for both.
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in ('agent_job_effects','agent_plans','agent_jobs','agent_memories','conversations')
order by tablename;

-- V3. Owner policies on the new tables.
-- Expected: agent_job_effects_owner_all and agent_plans_owner_all present.
select tablename, policyname, cmd, roles
from pg_policies
where schemaname = 'public'
  and tablename in ('agent_job_effects','agent_plans')
order by tablename, policyname;

-- V4. RLS coverage on the tables this code touches (pre-existing tables
--     should already have RLS from Lovable; investigate any false).
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in ('agent_jobs','agent_memories','bot_groups','bot_group_members',
                    'conversations','messages','agent_usage_balances','agent_usage_operations')
order by tablename;

-- V5. Group coordinator membership: every group's coordinator must be one
--     of its members (the chat picks speakers from bot_group_members and
--     wraps up with the coordinator; a non-member coordinator is a bug).
-- Expected: 0 rows.
select g.id as group_id, g.name, g.coordinator_id
from public.bot_groups g
where g.coordinator_id is not null
  and not exists (select 1 from public.bot_group_members m
                  where m.group_id = g.id and m.bot_id = g.coordinator_id);

-- V6. Group members must belong to the group owner (no cross-user bots).
-- Expected: 0 rows.
select m.group_id, m.bot_id, b.owner_id as bot_owner, g.owner_id as group_owner
from public.bot_group_members m
join public.bot_groups g on g.id = m.group_id
join public.bots b on b.id = m.bot_id
where b.owner_id <> g.owner_id;

-- V7. Usage limits: atomic charge/status RPCs exist and balances are sane.
-- Expected: both functions listed; second query returns 0 rows.
select proname from pg_proc
where proname in ('agent_usage_status','charge_agent_usage','record_trial_tokens')
order by proname;

select user_id, usage_day, count(*) as rows_per_day
from public.agent_usage_balances
group by user_id, usage_day
having count(*) > 1;

-- V8. One active background job per user (code invariant).
-- Expected: 0 rows.
select user_id, count(*) as active_jobs
from public.agent_jobs
where status in ('queued','running','waiting_user')
group by user_id
having count(*) > 1;

-- V9. No orphan effects / plans (FKs should make this impossible).
-- Expected: 0 and 0.
select
  (select count(*) from public.agent_job_effects e
    where not exists (select 1 from public.agent_jobs j where j.id = e.job_id)) as orphan_effects,
  (select count(*) from public.agent_plans p
    where not exists (select 1 from public.conversations c where c.id = p.conversation_id)) as orphan_plans;

-- V10. Memory scoping sanity: private memories point at a bot of the same
--      owner (a mismatch would leak one user's bank into another's bot).
-- Expected: 0 rows.
select m.id, m.user_id, m.bot_id, b.owner_id
from public.agent_memories m
join public.bots b on b.id = m.bot_id
where b.owner_id <> m.user_id;

-- ============================================================================
-- ROLLBACK (DELIBERATE ONLY — uncomment and run as one block)
-- Drops Phase 0/1 schema. Checkpoint/plan/summary/provenance data is lost;
-- the app detects the missing schema and returns to legacy fail-soft mode.
-- ============================================================================
-- begin;
-- drop table if exists public.agent_job_effects;
-- drop table if exists public.agent_plans;
-- alter table public.agent_jobs
--   drop column if exists checkpoint,
--   drop column if exists lease_until,
--   drop column if exists next_run_at,
--   drop column if exists steps_used,
--   drop column if exists budget_steps,
--   drop column if exists deadline_at,
--   drop column if exists notify_call,
--   drop column if exists notified_at,
--   drop column if exists attempts,
--   drop column if exists cancel_requested_at;
-- alter table public.agent_jobs drop constraint if exists agent_jobs_status_check;
-- alter table public.conversations
--   drop column if exists context_summary,
--   drop column if exists context_summary_at;
-- alter table public.agent_memories
--   drop column if exists source,
--   drop column if exists source_conversation_id;
-- drop index if exists public.agent_memories_recall_idx;
-- drop index if exists public.agent_memories_dedupe_idx;
-- commit;
