-- Публічний бакет для apk-додатка (кнопка «Додаток» на сайті качає звідси).
-- Лише додає бакет. Права на запис НЕ видаємо: політик INSERT/UPDATE/DELETE для storage.objects
-- у цьому бакеті немає, тож anon/authenticated писати не можуть. Файл завантажує власник проєкту
-- через Supabase CLI (`supabase storage cp --remote`), який працює з правами проєкту.
-- Читання публічне (бакет public), у ньому лише публічний apk без секретів.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('apk', 'apk', true, 157286400, array['application/vnd.android.package-archive'])
on conflict (id) do nothing;
