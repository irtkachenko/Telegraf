-- Виправлення rpc_edit_message після рев'ю E2EE.
-- Не змінює існуючі міграції і не дропає таблиці.
--
-- 1) Замінюємо errcode з '400' на 'P0001' для rpc_edit_message.
--    Логіка функції залишається unchanged, змінюється тільки код помилки.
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
        raise exception 'Bad Request: encrypted messages cannot be edited' using errcode = 'P0001';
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