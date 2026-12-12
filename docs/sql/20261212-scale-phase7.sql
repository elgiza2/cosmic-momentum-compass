-- ============================================================================
-- Ceyo Phase 7 schema (2026-12-12): speed & scale without spending.
-- Missing indexes for the hot query shapes + a small SLO events table.
--
-- WHY THIS FILE EXISTS
--   AGENTS.md forbids editing supabase/migrations/ (Lovable manages the DB),
--   so this idempotent script lives in docs/sql/ for the owner to apply
--   through Lovable or the Supabase SQL editor. Code is fail-soft until it
--   is applied: queries still work (just slower at scale) and SLO recording
--   is a logged no-op. Applying it needs NO code change.
--
-- WHAT IS *NOT* HERE (already indexed in earlier phase files — no dupes):
--   agent_jobs due/lease/user-active/queue/user-kind-active/conversation,
--   agent_job_effects job, agent_plans user, agent_memories recall/dedupe,
--   team_tasks user/conversation, team_task_items task,
--   bot_group_memories group, voice_call_sessions user/conversation,
--   agent_browser_tasks bot/user.
--
-- HOW TO APPLY
--   1. Run this whole file once in the Supabase SQL editor (idempotent;
--      every index is skipped with a NOTICE if its table/columns are absent,
--      so applying before earlier phase files is safe).
--   2. Run the VERIFY section at the bottom; expected results are noted.
--   NOTE: plain CREATE INDEX briefly locks writes on each table. At current
--   scale that is seconds; if tables grow large, re-run the same statements
--   with CREATE INDEX CONCURRENTLY outside a transaction instead.
-- ============================================================================

begin;

do $$
declare
  spec record;
  missing text;
begin
  for spec in
    select * from (values
      -- Chat history: latest 150 per conversation set, steering polls,
      -- retry checks (conversation + time order is THE hot shape).
      ('messages_conversation_time_idx',
       'create index if not exists messages_conversation_time_idx on public.messages (conversation_id, created_at desc, id desc)',
       'messages', array['conversation_id','created_at','id']),
      -- Notifications + call-language: own recent messages.
      ('messages_user_time_idx',
       'create index if not exists messages_user_time_idx on public.messages (user_id, created_at desc)',
       'messages', array['user_id','created_at']),
      -- Bot timeline scan (newest threads of one bot for one owner).
      ('conversations_user_bot_time_idx',
       'create index if not exists conversations_user_bot_time_idx on public.conversations (user_id, bot_id, created_at desc, id desc)',
       'conversations', array['user_id','bot_id','created_at','id']),
      -- Session list: own visible conversations by recency.
      ('conversations_user_recent_idx',
       'create index if not exists conversations_user_recent_idx on public.conversations (user_id, is_hidden, updated_at desc)',
       'conversations', array['user_id','is_hidden','updated_at']),
      -- Routines of one bot (via its conversations) + library listing.
      ('conversations_bot_idx',
       'create index if not exists conversations_bot_idx on public.conversations (bot_id, updated_at desc)',
       'conversations', array['bot_id','updated_at']),
      -- Bootstrap: own bots/groups in creation order.
      ('bots_owner_created_idx',
       'create index if not exists bots_owner_created_idx on public.bots (owner_id, created_at)',
       'bots', array['owner_id','created_at']),
      ('bot_groups_owner_created_idx',
       'create index if not exists bot_groups_owner_created_idx on public.bot_groups (owner_id, created_at)',
       'bot_groups', array['owner_id','created_at']),
      ('bot_group_members_bot_idx',
       'create index if not exists bot_group_members_bot_idx on public.bot_group_members (bot_id)',
       'bot_group_members', array['bot_id']),
      -- Scheduler due-scan + own routines by next run.
      ('agent_routines_due_idx',
       'create index if not exists agent_routines_due_idx on public.agent_routines (active, next_run_at) where active',
       'agent_routines', array['active','next_run_at']),
      ('agent_routines_user_next_idx',
       'create index if not exists agent_routines_user_next_idx on public.agent_routines (user_id, next_run_at)',
       'agent_routines', array['user_id','next_run_at']),
      ('agent_routines_conversation_idx',
       'create index if not exists agent_routines_conversation_idx on public.agent_routines (conversation_id)',
       'agent_routines', array['conversation_id']),
      -- Bot profile activity + own job history (existing indexes are
      -- partial active-only / conversation-only).
      ('agent_jobs_bot_time_idx',
       'create index if not exists agent_jobs_bot_time_idx on public.agent_jobs (bot_id, created_at desc)',
       'agent_jobs', array['bot_id','created_at']),
      ('agent_jobs_user_time_idx',
       'create index if not exists agent_jobs_user_time_idx on public.agent_jobs (user_id, created_at desc)',
       'agent_jobs', array['user_id','created_at']),
      -- Notifier sweep: own recently-updated terminal jobs.
      ('agent_jobs_user_updated_idx',
       'create index if not exists agent_jobs_user_updated_idx on public.agent_jobs (user_id, status, updated_at desc)',
       'agent_jobs', array['user_id','status','updated_at']),
      -- Approvals projection (bot profile) + pending lookups.
      ('agent_action_requests_user_status_idx',
       'create index if not exists agent_action_requests_user_status_idx on public.agent_action_requests (user_id, status, created_at desc)',
       'agent_action_requests', array['user_id','status','created_at']),
      ('agent_action_requests_conversation_idx',
       'create index if not exists agent_action_requests_conversation_idx on public.agent_action_requests (conversation_id, status)',
       'agent_action_requests', array['conversation_id','status']),
      -- Team profile activity: items of one bot by recency.
      ('team_task_items_bot_time_idx',
       'create index if not exists team_task_items_bot_time_idx on public.team_task_items (bot_id, created_at desc)',
       'team_task_items', array['bot_id','created_at']),
      ('team_tasks_user_status_idx',
       'create index if not exists team_tasks_user_status_idx on public.team_tasks (user_id, status, created_at desc)',
       'team_tasks', array['user_id','status','created_at']),
      -- Browser profile tab: own tasks for one bot.
      ('agent_browser_tasks_user_bot_idx',
       'create index if not exists agent_browser_tasks_user_bot_idx on public.agent_browser_tasks (user_id, bot_id, updated_at desc)',
       'agent_browser_tasks', array['user_id','bot_id','updated_at']),
      -- People chat: thread history + membership lookups.
      ('people_messages_thread_time_idx',
       'create index if not exists people_messages_thread_time_idx on public.people_messages (thread_id, created_at, id)',
       'people_messages', array['thread_id','created_at','id']),
      ('people_thread_members_user_idx',
       'create index if not exists people_thread_members_user_idx on public.people_thread_members (user_id, thread_id)',
       'people_thread_members', array['user_id','thread_id']),
      ('people_reactions_thread_idx',
       'create index if not exists people_reactions_thread_idx on public.people_reactions (thread_id)',
       'people_reactions', array['thread_id']),
      -- Library / storage listing per owner+bot.
      ('agent_documents_user_bot_idx',
       'create index if not exists agent_documents_user_bot_idx on public.agent_documents (user_id, bot_id, created_at desc)',
       'agent_documents', array['user_id','bot_id','created_at']),
      ('bot_skills_bot_enabled_idx',
       'create index if not exists bot_skills_bot_enabled_idx on public.bot_skills (bot_id, enabled)',
       'bot_skills', array['bot_id','enabled'])
    ) as t(index_name, ddl, table_name, cols)
  loop
    select string_agg(c, ', ') into missing
    from unnest(spec.cols) as c
    where not exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = spec.table_name and column_name = c
    );
    if missing is not null then
      raise notice 'phase7: skipping % (missing %.%)', spec.index_name, spec.table_name, missing;
    else
      execute spec.ddl;
    end if;
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- SLO events (phase 7): real measured durations only — chat first reply,
-- call start, failed sends. No message content, no secrets. Written
-- fail-soft by the server (owner-scoped client) and by the client for its
-- own failed sends; read by the owner / operator queries below.
-- Retention: prune monthly, e.g.
--   delete from public.slo_events where created_at < now() - interval '90 days';
-- ----------------------------------------------------------------------------
create table if not exists public.slo_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete cascade,
  event text not null check (event in ('chat_first_reply','call_start','send_failed')),
  duration_ms integer not null check (duration_ms >= 0 and duration_ms <= 3600000),
  ok boolean not null default true,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists slo_events_event_time_idx
  on public.slo_events (event, created_at desc);
create index if not exists slo_events_user_time_idx
  on public.slo_events (user_id, created_at desc);

alter table public.slo_events enable row level security;

drop policy if exists slo_events_owner_insert on public.slo_events;
create policy slo_events_owner_insert on public.slo_events
  for insert with check (auth.uid() = user_id);
drop policy if exists slo_events_owner_select on public.slo_events;
create policy slo_events_owner_select on public.slo_events
  for select using (auth.uid() = user_id);
-- No update/delete policy for users; service role prunes/aggregates.

commit;

-- ============================================================================
-- VERIFY (run after applying; read-only)
-- ============================================================================
-- 1. Phase-7 indexes present (expect one row per name above whose table
--    exists; skipped ones were announced as NOTICEs during apply):
--    select indexname from pg_indexes where schemaname = 'public'
--      and indexname like '%\_idx' order by indexname;
-- 2. SLO table + RLS + policies:
--    select relrowsecurity from pg_class where relname = 'slo_events'; -- t
--    select policyname, cmd from pg_policies where tablename = 'slo_events';
--    -- expect slo_events_owner_insert INSERT + slo_events_owner_select SELECT
-- 3. SLO dashboard (last 24h; thresholds in src/lib/ceyo/slo.ts):
--    select event, count(*) as n,
--           round(percentile_cont(0.5) within group (order by duration_ms)) as p50_ms,
--           round(percentile_cont(0.95) within group (order by duration_ms)) as p95_ms,
--           round(100.0 * count(*) filter (where not ok) / count(*), 2) as error_pct
--      from public.slo_events
--     where created_at > now() - interval '24 hours'
--     group by event order by event;
--    -- ALERT if chat_first_reply p95 > 20000 or error_pct > 5,
--    --          call_start       p95 >  8000 or error_pct > 10,
--    --          send_failed count > 2% of chat_first_reply count (1h window).
-- 4. Hot query uses its index (expect Index Scan, not Seq Scan, at scale):
--    explain select id, content, created_at from public.messages
--     where conversation_id = '<a real conversation id>'
--     order by created_at desc, id desc limit 150;

-- ============================================================================
-- ROLLBACK (only if you must undo; indexes are safe to drop, SLO history lost)
-- ============================================================================
-- begin;
-- drop table if exists public.slo_events;
-- drop index if exists messages_conversation_time_idx;
-- drop index if exists messages_user_time_idx;
-- drop index if exists conversations_user_bot_time_idx;
-- drop index if exists conversations_user_recent_idx;
-- drop index if exists conversations_bot_idx;
-- drop index if exists bots_owner_created_idx;
-- drop index if exists bot_groups_owner_created_idx;
-- drop index if exists bot_group_members_bot_idx;
-- drop index if exists agent_routines_due_idx;
-- drop index if exists agent_routines_user_next_idx;
-- drop index if exists agent_routines_conversation_idx;
-- drop index if exists agent_jobs_bot_time_idx;
-- drop index if exists agent_jobs_user_time_idx;
-- drop index if exists agent_jobs_user_updated_idx;
-- drop index if exists agent_action_requests_user_status_idx;
-- drop index if exists agent_action_requests_conversation_idx;
-- drop index if exists team_task_items_bot_time_idx;
-- drop index if exists team_tasks_user_status_idx;
-- drop index if exists agent_browser_tasks_user_bot_idx;
-- drop index if exists people_messages_thread_time_idx;
-- drop index if exists people_thread_members_user_idx;
-- drop index if exists people_reactions_thread_idx;
-- drop index if exists agent_documents_user_bot_idx;
-- drop index if exists bot_skills_bot_enabled_idx;
-- commit;
