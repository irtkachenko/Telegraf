-- Сигналінг WebRTC-дзвінків.
-- У таблиці лежить ЛИШЕ шифротекст (Signal-сесія): SDP і ключі сервер не бачить.
-- Рядки короткоживучі: видаляються самі (тригер нижче), додаткові задачі cron не потрібні.

create table if not exists public.call_signals (
    id          uuid primary key default gen_random_uuid(),
    call_id     uuid not null,
    from_user   uuid not null references auth.users(id) on delete cascade,
    to_user     uuid not null references auth.users(id) on delete cascade,
    kind        text not null check (kind in ('offer', 'answer', 'reject', 'hangup', 'busy')),
    ciphertext  text not null,
    e2ee_type   smallint not null,
    created_at  timestamptz not null default now()
);

create index if not exists call_signals_to_user_created_idx
    on public.call_signals (to_user, created_at desc);

alter table public.call_signals enable row level security;

-- Бачити сигнал можуть лише відправник і одержувач.
drop policy if exists call_signals_select on public.call_signals;
create policy call_signals_select on public.call_signals
    for select to authenticated
    using (to_user = auth.uid() or from_user = auth.uid());

drop policy if exists call_signals_insert on public.call_signals;
create policy call_signals_insert on public.call_signals
    for insert to authenticated
    with check (
        from_user = auth.uid()
        and from_user <> to_user
        and exists (
            select 1
            from public.chats c
            where (c.user_id = auth.uid() and c.recipient_id = to_user)
               or (c.recipient_id = auth.uid() and c.user_id = to_user)
        )
    );

-- Політик на update/delete немає: змінювати й видаляти сигнали клієнти не можуть.

-- Самоочищення: після кожної вставки видаляємо сигнали старші за годину.
create or replace function public.call_signals_cleanup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    delete from public.call_signals where created_at < now() - interval '1 hour';
    return null;
end;
$$;

drop trigger if exists call_signals_cleanup_trg on public.call_signals;
create trigger call_signals_cleanup_trg
    after insert on public.call_signals
    for each statement execute function public.call_signals_cleanup();

-- Realtime: доставляємо нові сигнали одержувачу (з урахуванням RLS).
do $$
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (
           select 1 from pg_publication_tables
           where pubname = 'supabase_realtime'
             and schemaname = 'public'
             and tablename = 'call_signals'
       ) then
        alter publication supabase_realtime add table public.call_signals;
    end if;
end;
$$;