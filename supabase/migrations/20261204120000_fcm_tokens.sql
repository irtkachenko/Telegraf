-- FCM-токени нативного Android-додатка (замість старих Web Push підписок).
-- Лише додає нове: user_push_subscriptions лишається як є (її можна прибрати окремою міграцією пізніше).

create table if not exists public.user_fcm_tokens (
    token       text primary key check (char_length(token) between 20 and 4096),
    user_id     uuid not null references auth.users(id) on delete cascade,
    platform    text not null default 'android',
    updated_at  timestamptz not null default now()
);

create index if not exists user_fcm_tokens_user_idx on public.user_fcm_tokens (user_id);

alter table public.user_fcm_tokens enable row level security;
-- Політик немає: таблицю читає лише edge-функція (service_role), а змінюють RPC нижче.

-- Реєструє токен поточного пристрою. Якщо токен уже був в іншого акаунта (змінили обліковку
-- на телефоні), він переходить до поточного користувача.
create or replace function public.rpc_register_fcm_token(p_token text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    if auth.uid() is null then
        raise exception 'not authenticated' using errcode = '28000';
    end if;
    insert into public.user_fcm_tokens (token, user_id, updated_at)
    values (p_token, auth.uid(), now())
    on conflict (token) do update
        set user_id = excluded.user_id, updated_at = now();
end;
$$;

-- Прибирає токен цього користувача (вихід з акаунта).
create or replace function public.rpc_unregister_fcm_token(p_token text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    if auth.uid() is null then
        raise exception 'not authenticated' using errcode = '28000';
    end if;
    delete from public.user_fcm_tokens where token = p_token and user_id = auth.uid();
end;
$$;

revoke all on function public.rpc_register_fcm_token(text) from public, anon;
revoke all on function public.rpc_unregister_fcm_token(text) from public, anon;
grant execute on function public.rpc_register_fcm_token(text) to authenticated;
grant execute on function public.rpc_unregister_fcm_token(text) to authenticated;
