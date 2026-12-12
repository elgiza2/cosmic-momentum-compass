-- ============================================================================
-- Ceyo Phase 5 schema (2026-12-12): team tasks, shared group memory,
-- atomic bot creation under the free limit, ghost-coordinator check.
--
-- WHY THIS FILE EXISTS
--   AGENTS.md forbids editing supabase/migrations/ (Lovable manages the DB),
--   so this idempotent script lives in docs/sql/ for the owner to apply
--   through Lovable or the Supabase SQL editor. Code is fail-soft until it
--   is applied: team work runs in-memory for the turn, group memory is
--   empty, and bot creation falls back to a counted check + plain insert
--   (correct for one request; only true concurrency can race it — this
--   file closes that race). Applying it needs NO code change.
--
-- HOW TO APPLY
--   1. Run this whole file once in the Supabase SQL editor (idempotent).
--   2. Run the VERIFY section at the bottom; expected results are noted.
--   3. Restart/redeploy so the team schema probe re-runs. Server logs
--      should stop printing "team_tasks missing".
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. team_tasks + team_task_items: one team task = status + plan + items +
--    results + ONE shared step budget (teamTask.server.ts).
-- ----------------------------------------------------------------------------
create table if not exists public.team_tasks (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  group_id uuid references public.bot_groups (id) on delete set null,
  conversation_id uuid references public.conversations (id) on delete set null,
  coordinator_bot_id uuid,
  goal text not null default '',
  status text not null default 'running'
    check (status in ('running','completed','partial','failed','cancelled')),
  plan jsonb not null default '[]'::jsonb,
  budget_steps integer not null default 96,
  spent_steps integer not null default 0,
  report text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists team_tasks_user_idx
  on public.team_tasks (user_id, created_at desc);
create index if not exists team_tasks_conversation_idx
  on public.team_tasks (conversation_id);

create table if not exists public.team_task_items (
  id uuid primary key,
  task_id uuid not null references public.team_tasks (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  bot_id uuid,
  slice text not null default '',
  status text not null default 'running'
    check (status in ('running','done','failed','skipped_budget','pass')),
  result text,
  error text,
  steps_used integer not null default 0,
  -- One row per delegation/effect: a retry can never duplicate the work.
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists team_task_items_task_idx
  on public.team_task_items (task_id);

alter table public.team_tasks enable row level security;
alter table public.team_task_items enable row level security;

drop policy if exists team_tasks_owner_all on public.team_tasks;
create policy team_tasks_owner_all on public.team_tasks
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists team_task_items_owner_all on public.team_task_items;
create policy team_task_items_owner_all on public.team_task_items
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 2. bot_group_memories: shared team memory, owner+group scoped. A member's
--    private bank (agent_memories.bot_id) never lands here, and this table
--    is never read for another group or another user.
-- ----------------------------------------------------------------------------
create table if not exists public.bot_group_memories (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  group_id uuid not null references public.bot_groups (id) on delete cascade,
  content text not null,
  source_bot_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists bot_group_memories_group_idx
  on public.bot_group_memories (user_id, group_id, created_at desc);

alter table public.bot_group_memories enable row level security;
drop policy if exists bot_group_memories_owner_all on public.bot_group_memories;
create policy bot_group_memories_owner_all on public.bot_group_memories
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 3. create_bots_guarded(p_bots jsonb): atomic bot creation under the free
--    limit. Advisory lock per owner serializes concurrent creates; the
--    count check counts EVERY bot in the batch, so one create_team call
--    cannot slip a whole team past the free plan. Paid/trial comes from
--    the existing agent_usage_status() RPC (same source the app uses).
--    Raises 'BOT_LIMIT: ...' on refusal — callers must not fall back.
--    Returns a jsonb array of {id, name, description}.
-- ----------------------------------------------------------------------------
create or replace function public.create_bots_guarded(p_bots jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_status jsonb;
  v_paid boolean;
  v_count integer;
  v_needed integer;
  v_out jsonb := '[]'::jsonb;
  v_bot jsonb;
  v_row public.bots%rowtype;
begin
  if v_user is null then
    raise exception 'BOT_LIMIT: sign in required';
  end if;
  v_needed := coalesce(jsonb_array_length(p_bots), 0);
  if v_needed < 1 or v_needed > 8 then
    raise exception 'BOT_LIMIT: create 1 to 8 bots at a time';
  end if;
  -- Serialize this owner's creates for the rest of the transaction.
  perform pg_advisory_xact_lock(hashtext('ceyo-bots-' || v_user::text));
  begin
    v_status := public.agent_usage_status();
  exception when others then
    v_status := null;
  end;
  v_paid := coalesce((v_status ->> 'isPaid')::boolean, false)
         or coalesce((v_status ->> 'trialActive')::boolean, false);
  if not v_paid then
    select count(*) into v_count from public.bots where owner_id = v_user;
    if v_count + v_needed > 1 then
      raise exception 'BOT_LIMIT: the free plan includes one bot';
    end if;
  end if;
  for v_bot in select * from jsonb_array_elements(p_bots) loop
    insert into public.bots (owner_id, name, description, instructions, model, look)
    values (
      v_user,
      left(coalesce(v_bot ->> 'name', 'Bot'), 120),
      left(coalesce(v_bot ->> 'description', ''), 1000),
      left(coalesce(v_bot ->> 'instructions', ''), 12000),
      coalesce(nullif(v_bot ->> 'model', ''), 'qwen-3.8-27b'),
      coalesce(v_bot -> 'look', '{}'::jsonb)
    )
    returning * into v_row;
    v_out := v_out || jsonb_build_object(
      'id', v_row.id, 'name', v_row.name, 'description', v_row.description);
  end loop;
  return v_out;
end;
$$;
revoke all on function public.create_bots_guarded(jsonb) from public;
grant execute on function public.create_bots_guarded(jsonb) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. Owner may delete their own bot group (the coordinator is a member now;
--    deleting a group must not delete a member bot). Added only if no
--    delete policy exists yet.
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'bot_groups' and cmd = 'DELETE'
  ) then
    create policy bot_groups_owner_delete on public.bot_groups
      for delete using (auth.uid() = owner_id);
  end if;
end $$;

commit;

-- ============================================================================
-- VERIFY (run after applying)
-- ============================================================================
-- 1. Tables + RLS on (expect 3 rows, relrowsecurity = true):
-- select relname, relrowsecurity from pg_class
-- where relname in ('team_tasks','team_task_items','bot_group_memories');
-- 2. Policies (expect owner_all on each of the 3 tables):
-- select tablename, policyname, cmd from pg_policies
-- where tablename in ('team_tasks','team_task_items','bot_group_memories');
-- 3. Guarded creation exists and is executable by authenticated:
-- select proname from pg_proc where proname = 'create_bots_guarded';
-- 4. Ghost coordinators left in existing data (expect 0 after re-saving
--    those groups in the app; code falls back to the first member until
--    then, and never lets the ghost speak):
-- select g.id, g.name, g.coordinator_id
-- from public.bot_groups g
-- where g.coordinator_id is not null
--   and not exists (select 1 from public.bot_group_members m
--                   where m.group_id = g.id and m.bot_id = g.coordinator_id);
-- 5. Free-limit race probe (as a free user with 1 bot, expect BOT_LIMIT):
-- select public.create_bots_guarded('[{"name":"Probe","instructions":"x"}]'::jsonb);

-- ============================================================================
-- ROLLBACK (manual, only if needed; team history + group memory are lost,
-- code returns to fail-soft in-memory team work automatically):
-- drop function if exists public.create_bots_guarded(jsonb);
-- drop table if exists public.team_task_items;
-- drop table if exists public.team_tasks;
-- drop table if exists public.bot_group_memories;
-- drop policy if exists bot_groups_owner_delete on public.bot_groups;
-- ============================================================================
