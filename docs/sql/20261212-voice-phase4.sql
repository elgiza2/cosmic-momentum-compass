-- Phase 4 voice metering: one row per LiveKit voice call.
-- Apply AFTER 20261212-task-slices-agent-plans.sql (any order vs phase 2/3).
-- Idempotent. Code is fail-soft before this is applied: calls work, turns
-- save in chat, only the metering row is skipped (logged server-side).
-- Never edit supabase/migrations/ (Lovable-owned); this file is applied
-- manually in the Supabase SQL editor.

create table if not exists public.voice_call_sessions (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  bot_id uuid,
  conversation_id uuid references public.conversations (id) on delete set null,
  group_id uuid,
  started_at timestamptz,
  ended_at timestamptz,
  duration_seconds integer not null default 0,
  turns integer not null default 0,
  tts_chars integer not null default 0,
  stt_seconds integer not null default 0,
  -- Estimate only (minutes are exact); verify against LiveKit billing.
  est_cost_usd numeric(10, 4) not null default 0,
  language text not null default 'en',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists voice_call_sessions_user_idx
  on public.voice_call_sessions (user_id, created_at desc);
create index if not exists voice_call_sessions_conversation_idx
  on public.voice_call_sessions (conversation_id);

alter table public.voice_call_sessions enable row level security;

-- Owner can read their own call metering; writes are service-role only
-- (signed voice-turn endpoint + authenticated follow-up fallback).
drop policy if exists voice_call_sessions_owner_select on public.voice_call_sessions;
create policy voice_call_sessions_owner_select
  on public.voice_call_sessions
  for select
  using (auth.uid() = user_id);

-- VERIFY (run after applying; expect: table exists, RLS on, 1 policy):
-- select relrowsecurity from pg_class where relname = 'voice_call_sessions';
-- select policyname, cmd from pg_policies where tablename = 'voice_call_sessions';
-- select count(*) from public.voice_call_sessions;

-- ROLLBACK (manual, only if needed):
-- drop table if exists public.voice_call_sessions;
