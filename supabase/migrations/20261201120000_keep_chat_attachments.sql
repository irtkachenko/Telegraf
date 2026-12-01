-- Вкладення в чатах мають зберігатися, як у Telegram.
--
-- Міграція 20260316230000_schedule_cleanup запланувала щоденну задачу
-- 'delete-expired-storage-assets', яка видаляла з бакета `attachments` УСІ файли,
-- старші за 24 години. Через це фото й файли у вчорашніх повідомленнях переставали
-- відкриватися. Знімаємо задачу з розкладу. Саму функцію лишаємо: вона нікому не
-- видана на виконання (див. 20260817000000_security_hardening) і нічого не робить сама.
--
-- Файли видаленого повідомлення клієнт прибирає сам (сервер не бачить шляхів у шифротексті).

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from cron.job where jobname = 'delete-expired-storage-assets') then
    perform cron.unschedule('delete-expired-storage-assets');
  end if;
end
$$;
