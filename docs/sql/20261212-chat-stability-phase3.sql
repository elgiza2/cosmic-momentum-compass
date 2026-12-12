-- Phase 3 chat stability (2026-12-12): edit/delete the user's OWN bot-chat
-- messages with server-side sender+role enforcement.
--
-- Apply in the Lovable/Supabase SQL editor AFTER the Phase 0/1 and Phase 2
-- files (independent of them, but keep the order). Idempotent: safe to run
-- twice. Until this is applied the client falls back to an owner-scoped
-- update restricted to role='user' (fail-soft), so nothing breaks either way.
--
-- Model: content is replaced on edit (metadata.edited_at stamped); delete
-- clears content + images and stamps metadata.deleted_at (tombstone). Later
-- model context skips tombstones and reads the edited text
-- (src/lib/ceyo/chatHistory.ts). Assistant rows and other users' rows can
-- never be touched through these functions.

create or replace function public.edit_own_message(p_message uuid, p_content text)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_rows int;
begin
  if p_content is null or length(trim(p_content)) = 0 then
    raise exception 'empty_message';
  end if;
  update public.messages
     set content = p_content,
         metadata = coalesce(metadata, '{}'::jsonb)
                    || jsonb_build_object('edited_at', to_jsonb(now()))
   where id = p_message
     and user_id = auth.uid()
     and role = 'user'
     and coalesce(metadata ->> 'deleted_at', '') = '';
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    raise exception 'not_own_message';
  end if;
end;
$$;

create or replace function public.delete_own_message(p_message uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_rows int;
begin
  update public.messages
     set content = '',
         metadata = coalesce(metadata, '{}'::jsonb)
                    || jsonb_build_object('deleted_at', to_jsonb(now()), 'images', '[]'::jsonb)
   where id = p_message
     and user_id = auth.uid()
     and role = 'user'
     and coalesce(metadata ->> 'deleted_at', '') = '';
  get diagnostics v_rows = row_count;
  -- Already-deleted own message is a no-op success (idempotent delete);
  -- anything else that matched nothing is not the caller's message.
  if v_rows = 0 and not exists (
    select 1 from public.messages
     where id = p_message and user_id = auth.uid() and role = 'user'
  ) then
    raise exception 'not_own_message';
  end if;
end;
$$;

revoke all on function public.edit_own_message(uuid, text) from public;
revoke all on function public.delete_own_message(uuid) from public;
grant execute on function public.edit_own_message(uuid, text) to authenticated;
grant execute on function public.delete_own_message(uuid) to authenticated;

-- VERIFY (run as an authenticated user; expect errors, not silent success):
--   select public.edit_own_message('00000000-0000-0000-0000-000000000000', 'x');
--     -> ERROR not_own_message
--   select public.delete_own_message('00000000-0000-0000-0000-000000000000');
--     -> ERROR not_own_message
--   Edit one of your own user messages from the app, reload: bubble shows
--   the new text + "Edited"; delete one: tombstone shows, and the bot's
--   next reply no longer uses the deleted text.

-- ROLLBACK:
--   drop function if exists public.edit_own_message(uuid, text);
--   drop function if exists public.delete_own_message(uuid);
--   (Client falls back to the owner-scoped update automatically.)
