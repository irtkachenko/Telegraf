-- ============================================================
-- Security hardening #2 (адитивно, ідемпотентно).
--
-- 1) Бакет `attachments`: при E2EE туди йдуть лише зашифровані blob
--    (application/octet-stream), тому перевірка allowed_mime_types на боці
--    сховища відхиляла файли. Знімаємо обмеження типів (розмір обмежує
--    file_size_limit, права доступу: RLS/політики сховища).
-- 2) Прибираємо застарілі RPC старого (Web Crypto) E2EE: вони більше не
--    використовуються клієнтом, але лишались доступними авторизованим
--    користувачам (зайва поверхня атаки, зокрема запис довільних
--    plaintext/encrypted_* полів у messages повз Signal-потік).
-- 3) e2ee_identity: SELECT лише для власного рядка та для співрозмовників зі
--    спільного чату (раніше `using (true)`: будь-хто міг перелічити ключі
--    всіх користувачів).
-- ============================================================

-- 1) Сховище (виконується лише якщо схема storage існує)
do $$
begin
  if to_regclass('storage.buckets') is not null then
    update storage.buckets set allowed_mime_types = null where id = 'attachments';
  end if;
end $$;

-- 2) Застарілі RPC
drop function if exists public.rpc_send_encrypted_message(uuid, text, text, text, uuid, jsonb, uuid);
drop function if exists public.rpc_get_public_key(uuid);
drop function if exists public.rpc_upsert_public_key(jsonb);

-- 3) e2ee_identity: власний рядок або співрозмовник зі спільного чату
drop policy if exists e2ee_identity_select on public.e2ee_identity;
create policy e2ee_identity_select on public.e2ee_identity
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1
      from public.chats c
      where (c.user_id = auth.uid() and c.recipient_id = e2ee_identity.user_id)
         or (c.recipient_id = auth.uid() and c.user_id = e2ee_identity.user_id)
    )
  );
