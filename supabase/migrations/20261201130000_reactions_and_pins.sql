-- Реакції на повідомлення та закріплене повідомлення в чаті.
-- Лише додає нове: існуючі таблиці й дані не змінюються.
--
-- Реакції (емодзі) зберігаються на сервері відкрито, як і інші метадані
-- (хто кому і коли пише). Текст і файли повідомлень лишаються наскрізно зашифрованими.

-- 1) Реакції: одна реакція від користувача на повідомлення (як у Telegram).
--    Зняття реакції = emoji null (UPDATE, а не DELETE): так realtime-події
--    фільтруються за chat_id і проходять через RLS.
create table if not exists public.message_reactions (
    message_id  uuid not null references public.messages(id) on delete cascade,
    chat_id     uuid not null references public.chats(id) on delete cascade,
    user_id     uuid not null references auth.users(id) on delete cascade,
    emoji       text check (emoji is null or char_length(emoji) between 1 and 16),
    updated_at  timestamptz not null default now(),
    primary key (message_id, user_id)
);

create index if not exists message_reactions_chat_idx
    on public.message_reactions (chat_id, updated_at desc);

alter table public.message_reactions enable row level security;

drop policy if exists message_reactions_select on public.message_reactions;
create policy message_reactions_select on public.message_reactions
    for select to authenticated
    using (
        exists (
            select 1 from public.chats c
            where c.id = message_reactions.chat_id
              and (c.user_id = auth.uid() or c.recipient_id = auth.uid())
        )
    );
-- Політик insert/update/delete немає: змінювати реакції можна лише через RPC нижче.

create or replace function public.rpc_toggle_reaction(p_message_id uuid, p_emoji text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
    v_chat_id uuid;
    v_current text;
    v_next text;
begin
    if p_emoji is null or char_length(p_emoji) not between 1 and 16 then
        raise exception 'Bad Request: invalid emoji' using errcode = '22023';
    end if;

    select m.chat_id into v_chat_id
    from public.messages m
    join public.chats c on c.id = m.chat_id
    where m.id = p_message_id
      and (c.user_id = auth.uid() or c.recipient_id = auth.uid());

    if v_chat_id is null then
        raise exception 'Forbidden: You are not a participant in this chat' using errcode = '42501';
    end if;

    select emoji into v_current
    from public.message_reactions
    where message_id = p_message_id and user_id = auth.uid();

    -- Та сама реакція ще раз = зняти її.
    v_next := case when v_current is not distinct from p_emoji then null else p_emoji end;

    insert into public.message_reactions (message_id, chat_id, user_id, emoji, updated_at)
    values (p_message_id, v_chat_id, auth.uid(), v_next, now())
    on conflict (message_id, user_id)
    do update set emoji = excluded.emoji, updated_at = excluded.updated_at;

    return v_next;
end;
$$;

revoke all on function public.rpc_toggle_reaction(uuid, text) from public, anon;
grant execute on function public.rpc_toggle_reaction(uuid, text) to authenticated;

do $$
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (
           select 1 from pg_publication_tables
           where pubname = 'supabase_realtime'
             and schemaname = 'public'
             and tablename = 'message_reactions'
       ) then
        alter publication supabase_realtime add table public.message_reactions;
    end if;
end;
$$;

-- 2) Закріплене повідомлення: одне на чат, спільне для обох учасників.
alter table public.chats
    add column if not exists pinned_message_id uuid
    references public.messages(id) on delete set null;

create or replace function public.rpc_pin_message(p_chat_id uuid, p_message_id uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    if not exists (
        select 1 from public.chats
        where id = p_chat_id
          and (user_id = auth.uid() or recipient_id = auth.uid())
    ) then
        raise exception 'Forbidden: You are not a participant in this chat' using errcode = '42501';
    end if;

    if p_message_id is not null and not exists (
        select 1 from public.messages where id = p_message_id and chat_id = p_chat_id
    ) then
        raise exception 'Bad Request: message is not in this chat' using errcode = '22023';
    end if;

    update public.chats set pinned_message_id = p_message_id where id = p_chat_id;
end;
$$;

revoke all on function public.rpc_pin_message(uuid, uuid) from public, anon;
grant execute on function public.rpc_pin_message(uuid, uuid) to authenticated;
