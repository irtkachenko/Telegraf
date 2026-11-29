-- Додавання підтримки WebRTC-звінків (аудіо/відео).
-- Адитивна міграція: створює таблицю calls, RLS, RPC-функції та індекси.
-- Не змінює і не дропає існуючі об'єкти.

-- 1) Таблиця дзвінків
create table if not exists public.calls (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.chats(id) on delete cascade,
  caller_id uuid not null references public.users(id),
  type text not null check (type in ('audio', 'video')) default 'audio',
  status text not null check (status in ('initiated', 'ringing', 'ongoing', 'completed', 'missed', 'declined')) default 'initiated',
  created_at timestamptz not null default now(),
  started_at timestamptz null,
  ended_at timestamptz null
);

-- 2) Індекси для швидкого пошуку
create index if not exists idx_calls_chat_id on public.calls(chat_id);
create index if not exists idx_calls_caller_id on public.calls(caller_id);
create index if not exists idx_calls_status on public.calls(status);

-- 3) RLS: читати/писати можуть тільки учасники чату
alter table public.calls enable row level security;

create policy if not exists calls_select_participants
  on public.calls for select
  to authenticated
  using (
    exists (
      select 1 from public.chats
      where chats.id = calls.chat_id
        and (chats.user_id = auth.uid() or chats.recipient_id = auth.uid())
    )
  );

create policy if not exists calls_insert_caller
  on public.calls for insert
  to authenticated
  with check (caller_id = auth.uid());

create policy if not exists calls_update_participant
  on public.calls for update
  to authenticated
  using (
    exists (
      select 1 from public.chats
      where chats.id = calls.chat_id
        and (chats.user_id = auth.uid() or chats.recipient_id = auth.uid())
    )
  );

-- 4) RPC: створити дзвінок
create or replace function public.rpc_create_call(
  p_chat_id uuid,
  p_type text default 'audio'
)
returns public.calls
language plpgsql
security definer
set search_path = public
as $$
declare
  v_call public.calls;
  v_is_participant boolean;
begin
  -- Перевірка участі у чаті
  select (user_id = auth.uid() or recipient_id = auth.uid())
  into v_is_participant
  from public.chats
  where id = p_chat_id;

  if not v_is_participant then
    raise exception 'You are not a participant of this chat' using errcode = 'P0002';
  end if;

  -- Перевірка типу дзвінка
  if p_type not in ('audio', 'video') then
    raise exception 'Invalid call type' using errcode = 'P0003';
  end if;

  insert into public.calls (chat_id, caller_id, type, status)
  values (p_chat_id, auth.uid(), p_type, 'initiated')
  returning * into v_call;

  return v_call;
end;
$$;

grant execute on function public.rpc_create_call(uuid, text) to authenticated;

-- 5) RPC: оновити статус дзвінка
create or replace function public.rpc_update_call_status(
  p_call_id uuid,
  p_status text,
  p_started_at timestamptz default null,
  p_ended_at timestamptz default null
)
returns public.calls
language plpgsql
security definer
set search_path = public
as $$
declare
  v_call public.calls;
  v_is_participant boolean;
begin
  -- Перевірка існування та участі
  select c.* into v_call
  from public.calls c
  join public.chats ch on ch.id = c.chat_id
  where c.id = p_call_id
    and (ch.user_id = auth.uid() or ch.recipient_id = auth.uid());

  if v_call.id is null then
    raise exception 'Call not found or access denied' using errcode = 'P0004';
  end if;

  -- Перевірка валідного статусу
  if p_status not in ('initiated', 'ringing', 'ongoing', 'completed', 'missed', 'declined') then
    raise exception 'Invalid call status' using errcode = 'P0005';
  end if;

  update public.calls
  set status = p_status,
      started_at = coalesce(p_started_at, started_at),
      ended_at = coalesce(p_ended_at, ended_at)
  where id = p_call_id
  returning * into v_call;

  return v_call;
end;
$$;

grant execute on function public.rpc_update_call_status(uuid, text, timestamptz, timestamptz) to authenticated;