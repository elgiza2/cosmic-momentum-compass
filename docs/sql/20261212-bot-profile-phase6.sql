-- ============================================================================
-- Ceyo Phase 6 schema (2026-12-12): browser-task history for the bot
-- profile page (Activity / Approvals / Browser / Scheduled / Identity).
--
-- WHY THIS FILE EXISTS
--   AGENTS.md forbids editing supabase/migrations/ (Lovable manages the DB),
--   so this idempotent script lives in docs/sql/ for the owner to apply
--   through Lovable or the Supabase SQL editor. The other profile tabs read
--   existing tables (agent_jobs, team_task_items, messages task updates,
--   agent_action_requests via a safe server projection, agent_routines,
--   bots, agent_memories) and need no schema. Only browser visits had no
--   history table: agent_browser_contexts holds the one live session, not
--   past tasks. Code is fail-soft until this is applied: recording is a
--   no-op and the Browser tab shows the live session only (or an honest
--   empty state). Applying it needs NO code change.
--
-- HOW TO APPLY
--   1. Run this whole file once in the Supabase SQL editor (idempotent).
--   2. Run the VERIFY section at the bottom; expected results are noted.
--   3. Redeploy/restart. New browser visits then appear in the profile.
-- ============================================================================

begin;

create table if not exists public.agent_browser_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  bot_id uuid not null references public.bots (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  title text not null default '',
  host text not null default '',
  status text not null default 'running'
    check (status in ('running','completed','failed','waiting')),
  last_action text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists agent_browser_tasks_bot_idx
  on public.agent_browser_tasks (bot_id, updated_at desc);
create index if not exists agent_browser_tasks_user_idx
  on public.agent_browser_tasks (user_id, updated_at desc);

alter table public.agent_browser_tasks enable row level security;

-- Owner reads own history (profile tab); writes are service-role only
-- (the agent loop recorder), so no insert/update/delete policy for users.
drop policy if exists agent_browser_tasks_owner_select on public.agent_browser_tasks;
create policy agent_browser_tasks_owner_select on public.agent_browser_tasks
  for select using (auth.uid() = user_id);

commit;

-- ============================================================================
-- VERIFY (run after applying; read-only)
-- ============================================================================
-- 1. Table + RLS + policy exist:
--    select relrowsecurity from pg_class where relname = 'agent_browser_tasks';
--    -- expect: t
--    select policyname, cmd from pg_policies
--     where tablename = 'agent_browser_tasks';
--    -- expect: agent_browser_tasks_owner_select | SELECT
-- 2. No cross-user visibility (run as two different users in the app, or):
--    select count(*) from public.agent_browser_tasks; -- as anon: expect 0/error
-- 3. After the bot next opens a site, one row per visit appears:
--    select host, status, last_action, updated_at
--      from public.agent_browser_tasks order by updated_at desc limit 5;
--    -- expect: status completed (or failed), host = the visited site

-- ============================================================================
-- ROLLBACK (only if you must undo; drops browser-task history)
-- ============================================================================
-- begin;
-- drop policy if exists agent_browser_tasks_owner_select on public.agent_browser_tasks;
-- drop table if exists public.agent_browser_tasks;
-- commit;
