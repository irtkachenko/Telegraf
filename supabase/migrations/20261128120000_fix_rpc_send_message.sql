-- Виправлення rpc_send_message після рев'ю E2EE.
-- Не змінює існуючі міграції і не дропає таблиці.
--
-- 1) Прибираємо застаріле 5-параметровове перевантаження rpc_send_message.
--    Лишаємо 9-параметровове з міграції 20261117000000_e2ee.sql.
drop function if exists public.rpc_send_message(uuid, text, uuid, jsonb, uuid);

-- 2) 9-параметровове rpc_send_message: прибираємо власне
--    perform public.check_action_limit('message_send'), бо ліміт вже рахують
--    тригери на таблиці messages (міграція 20260321153000 свідково прибрала
--    подвійний підрахунок, щоб не було подвійного ліміту на одне повідомлення).
create or replace function public.rpc_send_message(
    p_chat_id uuid,
    p_content text default null,
    p_reply_to_id uuid default null,
    p_attachments jsonb default '[]'::jsonb,
    p_client_id uuid default null,
    p_id uuid default null,
    p_is_encrypted boolean default false,
    p_ciphertext text default null,
    p_e2ee_type smallint default null
)
returns public.messages
language plpgsql
security definer
set search_path = public
as $$
declare
    new_message public.messages;
    v_is_participant boolean;
begin
    select exists (
        select 1
        from public.chats
        where id = p_chat_id
          and (user_id = auth.uid() or recipient_id = auth.uid())
    ) into v_is_participant;

    if not v_is_participant then
        raise exception 'Forbidden: You are not a participant in this chat' using errcode = '42501';
    end if;

    insert into public.messages(
        id, chat_id, sender_id, content, reply_to_id, attachments, client_id,
        is_encrypted, ciphertext, e2ee_type
    )
    values (
        coalesce(p_id, gen_random_uuid()), p_chat_id, auth.uid(), p_content, p_reply_to_id,
        p_attachments, p_client_id, p_is_encrypted, p_ciphertext, p_e2ee_type
    )
    returning * into new_message;

    return new_message;
end;
$$;

grant execute on function public.rpc_send_message(uuid, text, uuid, jsonb, uuid, uuid, boolean, text, smallint) to authenticated;

-- 3) rpc_edit_message: забороняємо редагувати зашифровані повідомлення.
--    Решта логіки зберігаємо без змін.
create or replace function public.rpc_edit_message(p_message_id uuid, p_content text)
returns public.messages
language plpgsql
security definer
set search_path = public
as $$
declare
    updated_message public.messages;
    v_is_encrypted boolean;
begin
    select is_encrypted into v_is_encrypted
    from public.messages
    where id = p_message_id;

    if v_is_encrypted then
        raise exception 'Bad Request: encrypted messages cannot be edited' using errcode = '400';
    end if;

    update public.messages
    set content = p_content,
        updated_at = now()
    where id = p_message_id
      and sender_id = auth.uid()
    returning * into updated_message;

    if updated_message.id is null then
        raise exception 'Message not found or not owned' using errcode = 'P0001';
    end if;

    return updated_message;
end;
$$;
