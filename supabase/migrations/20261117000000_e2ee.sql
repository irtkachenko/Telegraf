-- E2EE (Signal Protocol: X3DH + Double Ratchet)
-- Сервер зберігає ЛИШЕ публічні ключі та шифротекст. Приватні ключі — тільки в браузері.

-- 0) Rate limit для видачі prekey bundle, щоб не вичерпували чужі one-time prekeys.
insert into public.rate_limit_config (action, max_count, window_seconds, enabled)
values ('e2ee_fetch_bundle', 30, 60, true)
on conflict (action) do update
set
  max_count = excluded.max_count,
  window_seconds = excluded.window_seconds,
  enabled = excluded.enabled;

-- 1. Публічна ідентичність користувача (один пристрій на акаунт)
create table if not exists public.e2ee_identity (
  user_id                 uuid primary key references auth.users (id) on delete cascade,
  registration_id         integer     not null,
  identity_key            text        not null, -- base64, публічний ключ
  signed_prekey_id        integer     not null,
  signed_prekey           text        not null, -- base64, публічний ключ
  signed_prekey_signature text        not null, -- base64, підпис identity-ключем
  updated_at              timestamptz not null default now()
);

-- 2. Одноразові prekeys (публічні частини)
create table if not exists public.e2ee_one_time_prekeys (
  user_id    uuid    not null references auth.users (id) on delete cascade,
  key_id     integer not null,
  public_key text    not null,
  primary key (user_id, key_id)
);

alter table public.e2ee_identity enable row level security;
alter table public.e2ee_one_time_prekeys enable row level security;

-- identity: публічні ключі можна читати всім авторизованим, писати — тільки своє
create policy e2ee_identity_select on public.e2ee_identity
  for select to authenticated using (true);
create policy e2ee_identity_insert on public.e2ee_identity
  for insert to authenticated with check (user_id = auth.uid());
create policy e2ee_identity_update on public.e2ee_identity
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- one-time prekeys: бачити/додавати/видаляти можна тільки свої.
-- Чужі видаються виключно через fetch_prekey_bundle (кожен ключ — один раз).
create policy e2ee_otk_select on public.e2ee_one_time_prekeys
  for select to authenticated using (user_id = auth.uid());
create policy e2ee_otk_insert on public.e2ee_one_time_prekeys
  for insert to authenticated with check (user_id = auth.uid());
create policy e2ee_otk_update on public.e2ee_one_time_prekeys
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy e2ee_otk_delete on public.e2ee_one_time_prekeys
  for delete to authenticated using (user_id = auth.uid());

-- 3. Видача prekey bundle: атомарно "спалює" один one-time prekey.
-- Виклик дозволений лише тому, хто має спільний 1:1 чат із target,
-- + rate limit, щоб не вичерпували чужі prekeys.
create or replace function public.fetch_prekey_bundle(target uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  idn public.e2ee_identity%rowtype;
  otk public.e2ee_one_time_prekeys%rowtype;
  v_shares_chat boolean;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;

  -- Rate limit: максимум 30 запитів на хвилі на одного користувача.
  perform public.check_action_limit('e2ee_fetch_bundle');

  -- Дозволити виклик лише тим, хто має спільний чат із target.
  select exists (
    select 1
    from public.chats
    where (user_id = auth.uid() and recipient_id = target)
       or (recipient_id = auth.uid() and user_id = target)
  ) into v_shares_chat;
  if not v_shares_chat then
    raise exception 'Forbidden: no shared chat with target' using errcode = '42501';
  end if;

  select * into idn from public.e2ee_identity where user_id = target;
  if not found then
    return null;
  end if;

  delete from public.e2ee_one_time_prekeys
   where user_id = target
     and key_id = (
       select key_id from public.e2ee_one_time_prekeys
        where user_id = target
        order by key_id
        limit 1
        for update skip locked
     )
  returning * into otk;

  return jsonb_build_object(
    'registration_id',         idn.registration_id,
    'identity_key',            idn.identity_key,
    'signed_prekey_id',        idn.signed_prekey_id,
    'signed_prekey',           idn.signed_prekey,
    'signed_prekey_signature', idn.signed_prekey_signature,
    'one_time_prekey', case
      when otk.key_id is null then null
      else jsonb_build_object('key_id', otk.key_id, 'public_key', otk.public_key)
    end
  );
end;
$$;

revoke all on function public.fetch_prekey_bundle(uuid) from public, anon;
grant execute on function public.fetch_prekey_bundle(uuid) to authenticated;

-- 4. Колонки для шифрованих повідомлень.
-- content уже nullable у цій схемі, рядок drop not null безпечний (no-op).
alter table public.messages
  add column if not exists is_encrypted boolean  not null default false,
  add column if not exists ciphertext   text,
  add column if not exists e2ee_type    smallint;

alter table public.messages alter column content drop not null;

alter table public.messages
  add constraint messages_e2ee_shape check (
    (is_encrypted and ciphertext is not null and e2ee_type in (1, 3) and content is null)
    or (not is_encrypted)
  );

-- 5) Оновлена мутація відправки: підтримує шифровані повідомлення.
-- Залишає перевірку учасника чату та rate limit із існуючої rpc_send_message.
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

    perform public.check_action_limit('message_send');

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
